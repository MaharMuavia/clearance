import { z } from 'zod';
import type { Json } from '../domain/ledger/canonical';
import type { LedgerBody, StoredEntry } from '../domain/ledger/chain';
import { mayRevert } from '../domain/requests/authorize';
import { checkRevert, planRevert } from '../domain/revert/plan';
import type { RevertPlan } from '../domain/revert/plan';
import { applyRevert, readForRevert } from '../jira/executor';
import type { JsonObject } from '../jira/executor';
import type { Actor } from '../jira/gateway';
import type { Caller, PipelineDeps } from './deps';
import { loadRole } from './roles';

/**
 * Undoing an executed agent write from its stored snapshot.
 *
 * It runs as the person who clicked, so Jira's permissions apply to them. It only runs
 * while the issue still holds what the agent wrote. The original ledger entry is never
 * touched: a `revert` entry pointing at it is appended before Jira is changed, and an
 * `execution` entry pointing at the revert records how it went.
 */

export type RevertCode =
  | 'REVERTED'
  | 'REVERT_CONFLICT'
  | 'ALREADY_REVERTED'
  | 'NOT_REVERSIBLE'
  | 'NOTHING_TO_REVERT'
  | 'SNAPSHOT_GONE'
  | 'NOT_FOUND'
  | 'NOT_APPROVER'
  | 'FAILED'
  | 'INVALID_INPUT'
  | 'ERROR';

export interface RevertResult {
  ok: boolean;
  code: RevertCode;
  reason: string;
  /** The seq of the execution entry that was asked to be undone. */
  seq: number | null;
  /** On REVERT_CONFLICT: what the agent wrote, and what the issue holds now. */
  expected?: Json;
  current?: Json;
  ledger: number[];
}

const SESSION: Actor = { kind: 'session' };
const inputSchema = z.object({ seq: z.number().int().min(1) });

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code.slice(0, 60);
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string' && name.length > 0) return name.slice(0, 60);
  }
  return 'UNKNOWN_ERROR';
}

/** What a revert did, in names only. The values stay in the snapshot. */
function planDetail(plan: RevertPlan): JsonObject {
  return plan.kind === 'set-field' ? { kind: plan.kind, field: plan.field } : { kind: plan.kind };
}

async function run(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<RevertResult> {
  const stop = (code: RevertCode, reason: string, extra: Partial<RevertResult> = {}): RevertResult => ({
    ok: false,
    code,
    reason,
    seq: null,
    ledger: [],
    ...extra,
  });

  const parsed = inputSchema.safeParse(payload);
  if (!parsed.success) return stop('INVALID_INPUT', 'A ledger entry number is required.');
  if (caller === null) return stop('NOT_APPROVER', 'You could not be identified, so nothing was reverted.');
  const { seq } = parsed.data;
  const now = deps.now();

  const settings = await deps.settings.load();
  const role = await loadRole(deps.jira, settings);
  if (!role.ok) return stop('ERROR', role.reason, { seq });
  const allowed = mayRevert(role.facts);
  if (!allowed.ok) return stop('NOT_APPROVER', 'Only Jira admins and members of the approvers group can revert a change.', { seq });

  const original = await deps.ledger.get(seq);
  if (original === null) return stop('NOT_FOUND', 'There is no ledger entry with that number.', { seq });
  if (original.event !== 'execution' || original.detail.ok !== true || original.detail.revert === true || original.tool === null) {
    return stop('NOT_REVERSIBLE', 'Only a change that an agent made successfully can be reverted.', { seq });
  }

  const planned = planRevertFor(original, await deps.snapshots.getByLedgerSeq(seq));
  if (!planned.ok) return stop(planned.code, planned.reason, { seq });
  const { plan, snapshot } = planned;

  const read = await readForRevert(deps.jira, SESSION, snapshot.issueKey, plan);
  if (!read.ok) return stop(read.kind === 'error' ? 'ERROR' : 'FAILED', read.reason, { seq });
  const check = checkRevert(plan, read.current);
  if (!check.ok) {
    return stop('REVERT_CONFLICT', 'The issue no longer holds what the agent wrote, so reverting would undo someone else’s change. Nothing was changed.', {
      seq,
      expected: check.expected,
      current: check.current,
    });
  }

  const body = (fields: Partial<LedgerBody>): LedgerBody => ({
    ts: now,
    event: 'revert',
    actor: caller.accountId,
    approver: null,
    agentLabel: null,
    tool: original.tool,
    target: { project: original.target.project, issue: snapshot.issueKey },
    decision: null,
    enforced: true,
    ruleId: null,
    requestId: original.requestId,
    payloadHash: original.payloadHash,
    refSeq: seq,
    detail: planDetail(plan),
    ...fields,
  });

  // Recorded first: nothing is changed in Jira that the ledger does not already know about.
  const revert = await deps.ledger.append(body({}));
  const seqs = [revert.entry.seq];
  const outcome = async (detail: JsonObject): Promise<void> => {
    const entry = await deps.ledger
      .append(body({ event: 'execution', refSeq: revert.entry.seq, detail: { ...detail, revert: true } }))
      .catch(() => null);
    if (entry !== null) seqs.push(entry.entry.seq);
  };

  // The claim. A snapshot is reverted at most once, whoever else is clicking.
  if (!(await deps.snapshots.markReverted(snapshot.id, revert.entry.seq))) {
    await outcome({ ok: false, error: 'ALREADY_REVERTED' });
    return stop('ALREADY_REVERTED', 'This change has already been reverted.', { seq, ledger: seqs });
  }

  const written = await applyRevert(deps.jira, SESSION, snapshot.issueKey, plan);
  if (!written.ok) {
    await deps.snapshots.unmarkReverted(snapshot.id, revert.entry.seq).catch(() => false);
    await outcome({ ok: false, status: written.status, error: written.error });
    return stop('FAILED', written.reason, { seq, ledger: seqs });
  }

  await outcome({ ok: true });
  return { ok: true, code: 'REVERTED', reason: 'Reverted. The previous value is back.', seq, ledger: seqs };
}

type Planned =
  | { ok: true; plan: RevertPlan; snapshot: NonNullable<Awaited<ReturnType<PipelineDeps['snapshots']['getByLedgerSeq']>>> }
  | { ok: false; code: RevertCode; reason: string };

function planRevertFor(original: StoredEntry, snapshot: Awaited<ReturnType<PipelineDeps['snapshots']['getByLedgerSeq']>>): Planned {
  if (snapshot === null) {
    // No snapshot means either a tool that never has one, or one past its retention period.
    const shape = planRevert(original.tool ?? '', {}, {});
    if (!shape.ok && shape.reason.startsWith('This kind')) return { ok: false, code: 'NOT_REVERSIBLE', reason: shape.reason };
    return {
      ok: false,
      code: 'SNAPSHOT_GONE',
      reason: 'The stored before and after values of this change are no longer kept, so it cannot be reverted from Clearance.',
    };
  }
  if (snapshot.revertedSeq !== null) return { ok: false, code: 'ALREADY_REVERTED', reason: 'This change has already been reverted.' };
  const planned = planRevert(snapshot.tool, snapshot.before, snapshot.after);
  if (!planned.ok) return planned;
  return { ok: true, plan: planned.plan, snapshot };
}

export async function revertChange(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<RevertResult> {
  try {
    return await run(deps, payload, caller);
  } catch (error) {
    return {
      ok: false,
      code: 'ERROR',
      reason: `Clearance could not complete the revert (${errorCode(error)}). Nothing was changed.`,
      seq: null,
      ledger: [],
    };
  }
}
