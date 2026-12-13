import { randomUUID } from 'node:crypto';
import { getAppContext } from '@forge/api';
import { ledgerRepo } from '../db/ledger-repo';
import { policyRepo } from '../db/policy-repo';
import { requestRepo } from '../db/request-repo';
import { ledgerTableDdl } from '../db/schema';
import { describeSqlError, forgeSql } from '../db/sql';
import type { SqlPort } from '../db/sql';
import { recordHash } from '../domain/ledger/chain';
import type { LedgerBody } from '../domain/ledger/chain';
import { compareCheckpoint } from '../domain/ledger/checkpoint';
import type { Checkpoint } from '../domain/ledger/checkpoint';
import { evaluatePolicy } from '../domain/policy/evaluate';
import type { PolicyCall } from '../domain/policy/evaluate';
import { bootstrap } from './bootstrap';

/**
 * Development-only self-test of the storage layer against the real database.
 *
 * The ledger exercise (append 200 entries, verify, tamper, verify again) runs on a scratch
 * table with the ledger's exact definition, created and dropped here. The real ledger is
 * never modified: there is no code anywhere that can update or delete its rows.
 *
 * Refuses to run outside the development environment.
 */

const SCRATCH = 'ledger_selftest';
const ROWS = 200;
const BURST = 8;
const TAMPER_SEQ = 137;
const DELETE_SEQ = 50;
const ACTORS = 4;

interface Step {
  name: string;
  ok: boolean;
  detail: unknown;
}

export interface SelfTestReport {
  ok: boolean;
  elapsedMs: number;
  steps: Step[];
}

const body = (index: number): LedgerBody => ({
  ts: Date.now(),
  event: 'decision',
  actor: `selftest-user-${index % ACTORS}`,
  approver: null,
  agentLabel: 'selftest',
  tool: 'add-comment',
  target: { project: 'SELF', issue: `SELF-${index + 1}` },
  decision: 'cleared',
  enforced: true,
  ruleId: null,
  requestId: null,
  payloadHash: null,
  refSeq: null,
  detail: { index },
});

const sample = (overrides: Partial<PolicyCall>): PolicyCall => ({
  tool: 'add-comment',
  project: 'SELF',
  issueType: 'Task',
  actorGroups: [],
  targetStatus: null,
  targetStatusCategory: null,
  field: null,
  signals: [],
  ...overrides,
});

export async function runSelfTest(db: SqlPort): Promise<SelfTestReport> {
  const started = Date.now();
  const steps: Step[] = [];
  const ledger = ledgerRepo(db, SCRATCH);
  let checkpoint: Checkpoint | null = null;

  /** Runs one step. A step passes when it resolves to an object whose `ok` is true. */
  const step = async (name: string, run: () => Promise<{ ok: boolean; [key: string]: unknown }>): Promise<boolean> => {
    try {
      const { ok, ...detail } = await run();
      steps.push({ name, ok, detail });
      return ok;
    } catch (error) {
      steps.push({ name, ok: false, detail: { threw: describeSqlError(error) } });
      return false;
    }
  };

  const plan: Array<[string, () => Promise<{ ok: boolean; [key: string]: unknown }>]> = [
    [
      'migrations and default rules',
      async () => {
        const result = await bootstrap(db);
        return { ok: true, applied: result.applied, seeded: result.seeded };
      },
    ],
    [
      'create scratch ledger table',
      async () => {
        await db.ddl(`DROP TABLE IF EXISTS ${SCRATCH}`);
        await db.ddl(ledgerTableDdl(SCRATCH));
        return { ok: (await ledger.head()) === null };
      },
    ],
    [
      'a second insert of the same seq is reported as a duplicate',
      async () => {
        const { entry } = await ledger.append(body(0));
        const again = await ledger.insert(entry);
        return { ok: entry.seq === 1 && !again, seq: entry.seq, secondInsertAccepted: again };
      },
    ],
    [
      `append up to ${ROWS} entries, ${BURST} of them at the same time`,
      async () => {
        const t0 = Date.now();
        const burst = await Promise.all(Array.from({ length: BURST }, (_v, i) => ledger.append(body(1 + i))));
        let maxAttempts = Math.max(...burst.map((result) => result.attempts));
        const burstRetries = burst.filter((result) => result.attempts > 1).length;
        for (let index = 1 + BURST; index < ROWS; index += 1) {
          const { attempts } = await ledger.append(body(index));
          maxAttempts = Math.max(maxAttempts, attempts);
        }
        const head = await ledger.head();
        return { ok: head?.seq === ROWS, headSeq: head?.seq ?? null, burstRetries, maxAttempts, ms: Date.now() - t0 };
      },
    ],
    [
      'the untouched chain verifies',
      async () => {
        const t0 = Date.now();
        const result = await ledger.verify();
        if (result.ok && result.head !== null) checkpoint = { ...result.head, ts: Date.now() };
        return { ok: result.ok && result.checked === ROWS, checked: result.checked, ms: Date.now() - t0 };
      },
    ],
    [
      'rate-cap count reads the ledger correctly',
      async () => {
        const counted = await ledger.countDecisionsSince('selftest-user-0', 'add-comment', started - 60_000);
        const other = await ledger.countDecisionsSince('selftest-user-0', 'create-issue', started - 60_000);
        const future = await ledger.countDecisionsSince('selftest-user-0', 'add-comment', Date.now() + 60_000);
        return { ok: counted === ROWS / ACTORS && other === 0 && future === 0, counted, expected: ROWS / ACTORS };
      },
    ],
    [
      `editing entry ${TAMPER_SEQ} is detected and named`,
      async () => {
        const changed = await db.run(`UPDATE ${SCRATCH} SET decision = 'refused' WHERE seq = ?`, [TAMPER_SEQ]);
        const result = await ledger.verify();
        const named = !result.ok && result.break.seq === TAMPER_SEQ && result.break.reason === 'hash-mismatch';
        return {
          ok: changed === 1 && named,
          rowsChanged: changed,
          verifier: result.ok ? { ok: true } : { ok: false, checked: result.checked, seq: result.break.seq, reason: result.break.reason },
        };
      },
    ],
    [
      'restoring the entry makes the chain verify again',
      async () => {
        await db.run(`UPDATE ${SCRATCH} SET decision = 'cleared' WHERE seq = ?`, [TAMPER_SEQ]);
        const result = await ledger.verify();
        return { ok: result.ok && result.checked === ROWS, checked: result.checked };
      },
    ],
    [
      'rewriting the last entry with a fresh hash passes the chain but fails the checkpoint',
      async () => {
        const [last] = await ledger.page(ROWS - 1, 1);
        if (last === undefined || checkpoint === null) return { ok: false, reason: 'no head or no checkpoint' };
        const forgedHash = recordHash(last.prevHash, { ...last, actor: 'intruder' });
        await db.run(`UPDATE ${SCRATCH} SET actor = 'intruder', hash = ? WHERE seq = ?`, [forgedHash, ROWS]);
        const chain = await ledger.verify();
        const against = compareCheckpoint(checkpoint, await ledger.hashAt(checkpoint.seq));
        return { ok: chain.ok && against === 'mismatch', chainVerifies: chain.ok, checkpoint: against };
      },
    ],
    [
      `deleting entry ${DELETE_SEQ} is detected as a gap`,
      async () => {
        const changed = await db.run(`DELETE FROM ${SCRATCH} WHERE seq = ?`, [DELETE_SEQ]);
        const result = await ledger.verify();
        const named = !result.ok && result.break.seq === DELETE_SEQ + 1 && result.break.reason === 'seq-gap';
        return {
          ok: changed === 1 && named,
          verifier: result.ok ? { ok: true } : { ok: false, checked: result.checked, seq: result.break.seq, reason: result.break.reason },
        };
      },
    ],
    [
      'a held request can leave "pending" only once',
      async () => {
        const requests = requestRepo(db);
        const id = `selftest-${randomUUID()}`;
        const now = Date.now();
        try {
          await requests.insert({
            id,
            status: 'pending',
            requester: 'selftest-user-0',
            agentLabel: 'selftest',
            tool: 'add-comment',
            projectKey: 'SELF',
            issueKey: 'SELF-1',
            inputs: { issueKey: 'SELF-1', body: 'self-test' },
            payloadHash: 'f'.repeat(64),
            ruleId: null,
            reason: 'self-test',
            hits: [],
            before: {},
            createdAt: now,
            expiresAt: now + 60_000,
            decidedAt: null,
            decidedBy: null,
            decisionNote: null,
            executedAt: null,
            failureReason: null,
          });
          const found = await requests.findPending('selftest-user-0', 'f'.repeat(64));
          const race = await Promise.all(
            Array.from({ length: 4 }, (_v, i) =>
              requests.transition(id, 'pending', 'approved', { decidedAt: now, decidedBy: `approver-${i}` }),
            ),
          );
          const winners = race.filter(Boolean).length;
          const late = await requests.transition(id, 'pending', 'rejected', { decidedAt: now, decidedBy: 'late' });
          const executed = await requests.transition(id, 'approved', 'executed', { executedAt: now });
          const stored = await requests.get(id);
          const stillPending = await requests.findPending('selftest-user-0', 'f'.repeat(64));
          return {
            ok:
              found?.id === id &&
              winners === 1 &&
              !late &&
              executed &&
              stored?.status === 'executed' &&
              stored.decidedBy?.startsWith('approver-') === true &&
              stillPending === null,
            winners,
            lateTransitionAccepted: late,
            finalStatus: stored?.status ?? null,
          };
        } finally {
          await db.run('DELETE FROM requests WHERE id = ?', [id]);
        }
      },
    ],
    [
      'stored rules load and decide sample calls',
      async () => {
        const stored = await policyRepo(db).list();
        const rules = stored.map((item) => item.rule);
        const decisions = {
          cleanComment: evaluatePolicy(rules, sample({}), 'hold').decision,
          secretInComment: evaluatePolicy(rules, sample({ signals: ['payload.secret'] }), 'hold').decision,
          taintedIssue: evaluatePolicy(rules, sample({ signals: ['target.hidden-text'] }), 'hold').decision,
          createIssue: evaluatePolicy(rules, sample({ tool: 'create-issue' }), 'hold').decision,
        };
        return { ok: stored.length > 0, rules: stored.length, decisions };
      },
    ],
  ];

  try {
    for (const [name, run] of plan) {
      if (!(await step(name, run))) break;
    }
  } finally {
    await step('drop scratch ledger table', async () => {
      await db.ddl(`DROP TABLE IF EXISTS ${SCRATCH}`);
      return { ok: true };
    });
  }

  return { ok: steps.length === plan.length + 1 && steps.every((item) => item.ok), elapsedMs: Date.now() - started, steps };
}

/** The fixed responses declared for the web trigger in manifest.yml. */
type Output = { outputKey: 'passed' | 'failed' | 'unavailable' };

/**
 * Web trigger handler. The trigger is static: the caller only learns passed or failed, and
 * the report (step names, counts and timings; no issue content exists in this test) is
 * written to the app log. Answers "unavailable" in every environment except development.
 */
export async function selfTestHandler(): Promise<Output> {
  if (getAppContext().environmentType !== 'DEVELOPMENT') return { outputKey: 'unavailable' };
  try {
    const report = await runSelfTest(forgeSql);
    console.info(JSON.stringify({ job: 'selftest', ...report }));
    return { outputKey: report.ok ? 'passed' : 'failed' };
  } catch (error) {
    console.error(JSON.stringify({ job: 'selftest', ok: false, threw: describeSqlError(error) }));
    return { outputKey: 'failed' };
  }
}
