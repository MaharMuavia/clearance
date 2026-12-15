import type { ChainCheck } from '../../src/db/chain-check-repo';
import type { StoredBrief } from '../../src/db/brief-repo';
import type { StoredRule } from '../../src/db/policy-repo';
import type { Snapshot } from '../../src/db/snapshot-repo';
import { appendEntry } from '../../src/domain/ledger/append';
import { verifyChain } from '../../src/domain/ledger/verify';
import type { LedgerBody, StoredEntry } from '../../src/domain/ledger/chain';
import { defaultRules } from '../../src/domain/policy/defaults';
import type { Rule } from '../../src/domain/policy/model';
import type { HoldRequest, RequestStatus } from '../../src/domain/requests/model';
import { DEFAULT_SETTINGS } from '../../src/domain/settings';
import type { Settings } from '../../src/domain/settings';
import type { PipelineDeps } from '../../src/pipeline/deps';
import { FakeJira } from './fake-jira';

/**
 * In-memory versions of every store the pipeline uses, behaving like the real ones: the
 * ledger really chains its entries, and a request changes status only from the expected one.
 */

export const T0 = Date.UTC(2026, 11, 15, 9, 0, 0);

export interface World {
  deps: PipelineDeps;
  jira: FakeJira;
  entries: StoredEntry[];
  rules: StoredRule[];
  requests: Map<string, HoldRequest>;
  snapshots: Snapshot[];
  briefs: Map<string, StoredBrief>;
  /** The most recent chain verification, if any. */
  lastCheck: ChainCheck | null;
  /** The models the platform offers, with their prices in credits per million tokens. */
  models: Array<{ model: string; status: string; inputCredits: number; outputCredits: number }>;
  /** How many times the default rules were asked for. */
  seeded: number;
  /** Request ids pushed to the review board's queue, in order. */
  queued: string[];
  /** Make the queue refuse events, as it would if the platform were unavailable. */
  failQueue: boolean;
  /** Make saving a finished brief throw. */
  failBriefSave: boolean;
  settings: Settings;
  touched: string[];
  clock: { now: number };
  /** Make the next ledger appends throw, as they would if the database were unavailable. */
  breakLedger(error?: Error): void;
  repairLedger(): void;
  addRule(rule: Partial<Rule> & { id: string }): void;
}

export function world(): World {
  const jira = new FakeJira();
  const entries: StoredEntry[] = [];
  const requests = new Map<string, HoldRequest>();
  const snapshots: Snapshot[] = [];
  const briefs = new Map<string, StoredBrief>();
  const queued: string[] = [];
  const touched: string[] = [];
  const clock = { now: T0 };
  let nextRule = 0;
  const rules: StoredRule[] = defaultRules(() => `default-${String((nextRule += 1)).padStart(2, '0')}`).map((rule) => ({
    rule,
    updatedAt: T0,
    updatedBy: 'system',
    lastMatchedAt: null,
  }));
  let ledgerError: Error | null = null;
  let nextId = 0;

  const state: World = {
    jira,
    entries,
    rules,
    requests,
    snapshots,
    briefs,
    queued,
    lastCheck: null,
    models: [
      { model: 'claude-haiku-5-5', status: 'active', inputCredits: 5, outputCredits: 5 },
      { model: 'claude-sonnet-5-5', status: 'active', inputCredits: 20, outputCredits: 20 },
    ],
    seeded: 0,
    failQueue: false,
    failBriefSave: false,
    settings: { ...DEFAULT_SETTINGS },
    touched,
    clock,
    breakLedger(error = new Error('SQL_EXECUTION_ERROR')) {
      ledgerError = error;
    },
    repairLedger() {
      ledgerError = null;
    },
    addRule(rule) {
      const [template] = defaultRules(() => rule.id);
      if (template === undefined) throw new Error('no template rule');
      rules.push({
        rule: {
          ...template,
          name: rule.id,
          priority: 5,
          effect: 'allow',
          reason: 'Test rule.',
          ...rule,
          match: { ...template.match, signals: [], ...rule.match },
        },
        updatedAt: T0,
        updatedBy: 'test',
        lastMatchedAt: null,
      });
    },
    deps: {
      jira,
      boardAvailable: true,
      ready: async () => {},
      now: () => clock.now,
      newId: () => `id-${String((nextId += 1)).padStart(4, '0')}`,
      settings: {
        load: async () => ({ ...state.settings }),
        save: async (settings) => {
          state.settings = { ...settings };
        },
      },
      checks: {
        latest: async () => structuredClone(state.lastCheck),
        record: async (id, result, by, now) => {
          state.lastCheck = {
            id,
            ts: now,
            ok: result.ok,
            checked: result.checked,
            headSeq: result.ok ? (result.head?.seq ?? null) : null,
            headHash: result.ok ? (result.head?.hash ?? null) : null,
            breakSeq: result.ok ? null : result.break.seq,
            breakReason: result.ok ? null : result.break.reason,
            triggeredBy: by,
          };
        },
      },
      models: async () => structuredClone(state.models),
      seedDefaults: async () => {
        state.seeded += 1;
        return 0;
      },
      briefs: {
        queue: async (requestId, now) => {
          const createdAt = briefs.get(requestId)?.createdAt ?? now;
          briefs.set(requestId, { requestId, status: 'queued', brief: null, model: null, inputTokens: 0, outputTokens: 0, createdAt, updatedAt: now });
        },
        claim: async (requestId, now) => {
          const stored = briefs.get(requestId);
          if (stored === undefined || stored.status !== 'queued') return false;
          stored.status = 'running';
          stored.updatedAt = now;
          return true;
        },
        save: async (requestId, brief, now) => {
          if (state.failBriefSave) throw new Error('SQL_EXECUTION_ERROR');
          const stored = briefs.get(requestId);
          if (stored === undefined) return;
          Object.assign(stored, {
            status: brief.status,
            brief: structuredClone(brief),
            model: brief.model,
            inputTokens: brief.usage.inputTokens,
            outputTokens: brief.usage.outputTokens,
            updatedAt: now,
          });
        },
        get: async (requestId) => structuredClone(briefs.get(requestId) ?? null),
        usage: async () => {
          const byModel = new Map<string, { model: string; briefs: number; inputTokens: number; outputTokens: number }>();
          for (const stored of briefs.values()) {
            if (stored.model === null || stored.inputTokens + stored.outputTokens === 0) continue;
            const row = byModel.get(stored.model) ?? { model: stored.model, briefs: 0, inputTokens: 0, outputTokens: 0 };
            row.briefs += 1;
            row.inputTokens += stored.inputTokens;
            row.outputTokens += stored.outputTokens;
            byModel.set(stored.model, row);
          }
          return [...byModel.values()];
        },
      },
      board: {
        enqueue: async (requestId) => {
          if (state.failQueue) throw new Error('QUEUE_UNAVAILABLE');
          queued.push(requestId);
        },
      },
      ledger: {
        append(body: LedgerBody) {
          if (ledgerError !== null) return Promise.reject(ledgerError);
          return appendEntry({
            head: async () => {
              const last = entries.at(-1);
              return last === undefined ? null : { seq: last.seq, hash: last.hash };
            },
            insert: async (entry) => {
              entries.push(entry);
              return true;
            },
          }, body);
        },
        get: async (seq) => structuredClone(entries.find((entry) => entry.seq === seq) ?? null),
        query: async (filter, limit) =>
          entries
            .filter(
              (entry) =>
                (filter.event === undefined || entry.event === filter.event) &&
                (filter.actor === undefined || entry.actor === filter.actor) &&
                (filter.project === undefined || entry.target.project === filter.project) &&
                (filter.projects === undefined || (entry.target.project !== null && filter.projects.includes(entry.target.project))) &&
                (filter.issue === undefined || entry.target.issue === filter.issue) &&
                (filter.tool === undefined || entry.tool === filter.tool) &&
                (filter.decision === undefined || entry.decision === filter.decision) &&
                (filter.requestId === undefined || entry.requestId === filter.requestId) &&
                (filter.since === undefined || entry.ts >= filter.since) &&
                (filter.until === undefined || entry.ts < filter.until) &&
                (filter.beforeSeq === undefined || entry.seq < filter.beforeSeq),
            )
            .sort((a, b) => b.seq - a.seq)
            .slice(0, limit)
            .map((entry) => structuredClone(entry)),
        verify: async () => verifyChain(entries),
        hashAt: async (seq) => entries.find((entry) => entry.seq === seq)?.hash ?? null,
        decisionCounts: async (since) =>
          entries
            .filter((entry) => entry.event === 'decision' && entry.ts >= since)
            .map((entry) => ({ tool: entry.tool, actor: entry.actor, decision: entry.decision, enforced: entry.enforced, day: Math.floor(entry.ts / 86_400_000), n: 1 })),
        countDecisionsSince: async (actor, tool, since) =>
          entries.filter(
            (entry) =>
              entry.event === 'decision' &&
              entry.actor === actor &&
              entry.tool === tool &&
              entry.ts >= since &&
              (entry.decision === 'cleared' || entry.decision === 'held'),
          ).length,
      },
      policies: {
        list: async () => rules.map((stored) => ({ ...stored })),
        touchMatched: async (id) => {
          touched.push(id);
        },
        insert: async (rule, by, now) => {
          if (rules.some((stored) => stored.rule.id === rule.id)) return false;
          rules.push({ rule: structuredClone(rule), updatedAt: now, updatedBy: by, lastMatchedAt: null });
          return true;
        },
        update: async (rule, by, now) => {
          const stored = rules.find((item) => item.rule.id === rule.id);
          if (stored === undefined) return false;
          Object.assign(stored, { rule: structuredClone(rule), updatedAt: now, updatedBy: by });
          return true;
        },
        remove: async (id) => {
          const index = rules.findIndex((stored) => stored.rule.id === id);
          if (index < 0) return false;
          rules.splice(index, 1);
          return true;
        },
      },
      requests: {
        insert: async (request) => {
          requests.set(request.id, structuredClone(request));
        },
        get: async (id) => structuredClone(requests.get(id) ?? null),
        findPending: async (requester, payloadHash) => {
          const matches = [...requests.values()]
            .filter((item) => item.requester === requester && item.payloadHash === payloadHash && item.status === 'pending')
            .sort((a, b) => b.createdAt - a.createdAt);
          return structuredClone(matches[0] ?? null);
        },
        listByRequester: async (requester, limit) =>
          [...requests.values()]
            .filter((item) => item.requester === requester)
            .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
            .slice(0, limit)
            .map((item) => structuredClone(item)),
        listByIssue: async (issueKey, limit) =>
          [...requests.values()]
            .filter((item) => item.issueKey === issueKey)
            .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
            .slice(0, limit)
            .map((item) => structuredClone(item)),
        listOverdue: async (now, limit) =>
          [...requests.values()]
            .filter((item) => item.status === 'pending' && item.expiresAt <= now)
            .sort((a, b) => a.expiresAt - b.expiresAt)
            .slice(0, limit)
            .map((item) => structuredClone(item)),
        listByStatus: async (statuses, limit) =>
          [...requests.values()]
            .filter((item) => statuses.includes(item.status))
            .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
            .slice(0, limit)
            .map((item) => structuredClone(item)),
        refreshTarget: async (id, before, hits) => {
          const request = requests.get(id);
          if (request === undefined || request.status !== 'pending') return false;
          request.before = structuredClone(before);
          request.hits = structuredClone(hits);
          return true;
        },
        transition: async (id, from: RequestStatus, to: RequestStatus, patch = {}) => {
          const request = requests.get(id);
          if (request === undefined || request.status !== from) return false;
          request.status = to;
          if (patch.decidedAt !== undefined) request.decidedAt = patch.decidedAt;
          if (patch.decidedBy !== undefined) request.decidedBy = patch.decidedBy;
          if (patch.decisionNote !== undefined) request.decisionNote = patch.decisionNote;
          if (patch.executedAt !== undefined) request.executedAt = patch.executedAt;
          if (patch.failureReason !== undefined) request.failureReason = patch.failureReason;
          return true;
        },
      },
      snapshots: {
        insert: async (snapshot) => {
          snapshots.push(structuredClone(snapshot));
        },
        getByLedgerSeq: async (ledgerSeq) => structuredClone(snapshots.find((item) => item.ledgerSeq === ledgerSeq) ?? null),
        listByLedgerSeqs: async (seqs) => snapshots.filter((item) => seqs.includes(item.ledgerSeq)).map((item) => structuredClone(item)),
        listRecent: async (limit) =>
          [...snapshots]
            .sort((a, b) => b.ledgerSeq - a.ledgerSeq)
            .slice(0, limit)
            .map((item) => structuredClone(item)),
        markReverted: async (id, revertedSeq) => {
          const snapshot = snapshots.find((item) => item.id === id);
          if (snapshot === undefined || snapshot.revertedSeq !== null) return false;
          snapshot.revertedSeq = revertedSeq;
          return true;
        },
        unmarkReverted: async (id, revertedSeq) => {
          const snapshot = snapshots.find((item) => item.id === id);
          if (snapshot === undefined || snapshot.revertedSeq !== revertedSeq) return false;
          snapshot.revertedSeq = null;
          return true;
        },
        purgeBefore: async (ts) => {
          const keep = snapshots.filter((item) => item.createdAt >= ts);
          const removed = snapshots.length - keep.length;
          snapshots.splice(0, snapshots.length, ...keep);
          return removed;
        },
      },
    },
  };
  return state;
}
