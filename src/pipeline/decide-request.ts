import { z } from 'zod';
import type { LedgerBody } from '../domain/ledger/chain';
import { mayDecide } from '../domain/requests/authorize';
import { boundCall, changedFields, reviewHash, sameTarget } from '../domain/requests/binding';
import { isOverdue } from '../domain/requests/lifecycle';
import type { HoldRequest, RequestStatus } from '../domain/requests/model';
import { execute, prepare } from '../jira/executor';
import type { JsonObject } from '../jira/executor';
import type { Actor } from '../jira/gateway';
import { queueReview } from './board-queue';
import type { Caller, PipelineDeps } from './deps';
import { loadRole } from './roles';
import { executionDetail, targetHits } from './run';

/**
 * A human decides a held request.
 *
 * Approving executes: one call checks the approver, re-checks the payload and the target
 * against what was reviewed, takes the request out of `pending` with a single conditional
 * update, records the approval, and performs the write as the requester. The agent that
 * asked plays no part and does not need to still exist.
 *
 * The approval also names the version of the request the approver was shown (`seen`). If
 * the stored request has changed since, for example because another approver's attempt found
 * the issue changed and refreshed it, nothing runs until this approver has looked again.
 *
 * Order matters. Everything that can refuse happens while the request is still pending;
 * the conditional update is the point of no return and only one caller gets past it; the
 * approval is in the ledger before Jira is touched.
 */

export type DecideCode =
  | 'EXECUTED'
  | 'REJECTED'
  | 'FAILED'
  | 'TARGET_CHANGED'
  | 'STALE_VIEW'
  | 'EXPIRED'
  | 'NOT_FOUND'
  | 'NOT_PENDING'
  | 'NOT_APPROVER'
  | 'SELF_APPROVAL'
  | 'PAYLOAD_MISMATCH'
  | 'INVALID_INPUT'
  | 'ERROR';

export interface DecideResult {
  /** True only when the decision was carried out: the change executed, or the request was rejected. */
  ok: boolean;
  code: DecideCode;
  reason: string;
  requestId: string | null;
  /** The request's status after this call, when it is known. */
  status: RequestStatus | null;
  /** On TARGET_CHANGED: the touched fields that no longer hold what the approver saw. */
  changedFields?: string[];
  /** The ledger entries this call produced. */
  ledger: number[];
}

const inputSchema = z.object({
  requestId: z.string().trim().min(1).max(64),
  note: z.string().trim().min(1, 'A note is required.').max(500),
  /** The reviewHash of the request as the approver's page showed it. Checked only on approve. */
  seen: z.unknown().optional(),
});

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code.slice(0, 60);
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string' && name.length > 0) return name.slice(0, 60);
  }
  return 'UNKNOWN_ERROR';
}

function row(request: HoldRequest, approver: string, now: number, fields: Partial<LedgerBody>): LedgerBody {
  return {
    ts: now,
    event: 'approval',
    actor: request.requester,
    approver,
    agentLabel: request.agentLabel,
    tool: request.tool,
    target: { project: request.projectKey, issue: request.issueKey },
    decision: null,
    enforced: true,
    ruleId: request.ruleId,
    requestId: request.id,
    payloadHash: request.payloadHash,
    refSeq: null,
    detail: {},
    ...fields,
  };
}

type Gate =
  | { ok: true; request: HoldRequest; approver: string; note: string; seen: unknown; now: number }
  | { ok: false; result: DecideResult };

/** Everything approve and reject share: input, role, the request, and that it can still be decided. */
async function gate(deps: PipelineDeps, payload: unknown, caller: Caller | null, kind: 'approve' | 'reject'): Promise<Gate> {
  const stop = (code: DecideCode, reason: string, extra: Partial<DecideResult> = {}): Gate => ({
    ok: false,
    result: { ok: false, code, reason, requestId: null, status: null, ledger: [], ...extra },
  });

  const parsed = inputSchema.safeParse(payload);
  if (!parsed.success) return stop('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid input.');
  if (caller === null) return stop('NOT_APPROVER', 'You could not be identified, so nothing was decided.');
  const { requestId, note, seen } = parsed.data;
  const now = deps.now();

  const settings = await deps.settings.load();
  const role = await loadRole(deps.jira, settings);
  if (!role.ok) return stop('ERROR', role.reason);
  if (!role.approver) return stop('NOT_APPROVER', 'Only Jira admins and members of the approvers group can decide a held change.');

  const request = await deps.requests.get(requestId);
  if (request === null) return stop('NOT_FOUND', 'There is no request with that id.');
  const known = { requestId: request.id, status: request.status };

  if (kind === 'approve') {
    const allowed = mayDecide({ ...role.facts, fourEyes: settings.fourEyes, approver: caller.accountId, requester: request.requester });
    if (!allowed.ok) return stop(allowed.code, allowed.reason, known);
  }

  if (request.status !== 'pending') return stop('NOT_PENDING', `This request is already ${request.status}.`, known);

  if (isOverdue(request, now)) {
    const ledger: number[] = [];
    if (await deps.requests.transition(request.id, 'pending', 'expired', { decidedAt: now })) {
      const { entry } = await deps.ledger.append(row(request, caller.accountId, now, { event: 'expiry', actor: 'system', approver: null, agentLabel: null }));
      ledger.push(entry.seq);
    }
    return stop('EXPIRED', 'This request expired before it was decided. Nothing was changed.', { requestId: request.id, status: 'expired', ledger });
  }

  return { ok: true, request, approver: caller.accountId, note, seen, now };
}

async function approve(deps: PipelineDeps, request: HoldRequest, approver: string, note: string, seen: unknown, now: number): Promise<DecideResult> {
  const result = (ok: boolean, code: DecideCode, reason: string, status: RequestStatus, extra: Partial<DecideResult> = {}): DecideResult => ({
    ok,
    code,
    reason,
    requestId: request.id,
    status,
    ledger: [],
    ...extra,
  });

  // Payload binding: the call is rebuilt from the stored inputs and must match the hash
  // recorded when the hold was created.
  const bound = boundCall(request);
  if (!bound.ok) return result(false, 'PAYLOAD_MISMATCH', `${bound.reason} It will not be executed; reject it.`, 'pending');
  const call = bound.call;

  // Review binding: the approver approves the version of the request they were shown, or
  // looks again. Checked after the payload, so that altered inputs are still reported as such.
  if (seen !== reviewHash(request)) {
    return result(
      false,
      'STALE_VIEW',
      'This request has changed since your page loaded it, so nothing was executed. Look at it again as it is now, then decide.',
      'pending',
    );
  }

  // The write runs as the requester, so the requester's permissions are checked again, now.
  const actor: Actor = { kind: 'impersonated', accountId: request.requester };
  const loaded = await prepare(deps.jira, actor, call);
  if (!loaded.ok && loaded.kind === 'error') return result(false, 'ERROR', loaded.reason, 'pending');

  // Target binding: the approver executes what they saw, or reviews again.
  if (loaded.ok && !sameTarget(request.before, loaded.prepared.before)) {
    const fields = changedFields(request.before, loaded.prepared.before);
    const hits = [...targetHits(loaded.prepared), ...request.hits.filter((hit) => hit.source === 'payload')];
    if (!(await deps.requests.refreshTarget(request.id, loaded.prepared.before, hits))) {
      return result(false, 'NOT_PENDING', 'This request was decided by someone else a moment ago.', request.status);
    }
    const { entry } = await deps.ledger.append(row(request, approver, now, { event: 'target-changed', detail: { fields } }));
    // The brief described the old state of the issue, so the board is asked again.
    await queueReview(deps, await deps.settings.load(), request.id, now);
    return result(
      false,
      'TARGET_CHANGED',
      `The issue changed after this was put on hold (${fields.join(', ')}). Nothing was executed. Review the new state and approve again.`,
      'pending',
      { changedFields: fields, ledger: [entry.seq] },
    );
  }

  // The point of no return. Only one caller ever gets past this line for a request.
  const claimed = await deps.requests.transition(request.id, 'pending', 'approved', { decidedAt: now, decidedBy: approver, decisionNote: note });
  if (!claimed) {
    const current = await deps.requests.get(request.id);
    return result(false, 'NOT_PENDING', 'This request was decided by someone else a moment ago.', current?.status ?? request.status);
  }

  const seqs: number[] = [];
  const fail = async (reason: string, detail: JsonObject | null, code: DecideCode = 'FAILED'): Promise<DecideResult> => {
    if (detail !== null) {
      // Jira's own message goes back to the approver and onto the request, never into the ledger.
      const failure = await deps.ledger
        .append(row(request, approver, now, { event: 'execution', refSeq: seqs[0] ?? null, detail }))
        .catch(() => null);
      if (failure !== null) seqs.push(failure.entry.seq);
    }
    await deps.requests.transition(request.id, 'approved', 'failed', { failureReason: reason.slice(0, 500) }).catch(() => false);
    return result(false, code, reason, 'failed', { ledger: seqs });
  };

  let approvalSeq: number;
  try {
    approvalSeq = (await deps.ledger.append(row(request, approver, now, { event: 'approval' }))).entry.seq;
    seqs.push(approvalSeq);
  } catch (error) {
    return fail(`The approval could not be recorded in the ledger (${errorCode(error)}), so nothing was executed.`, null, 'ERROR');
  }

  if (!loaded.ok) return fail(`Approved, but it could not be executed: ${loaded.reason}`, { ok: false, cause: loaded.cause });

  const written = await execute(deps.jira, actor, call, loaded.prepared);
  if (!written.ok) return fail(`Approved, but it could not be executed: ${written.reason}`, { ok: false, status: written.status, error: written.error });

  const issueKey = loaded.prepared.issueKey ?? (typeof written.after.issueKey === 'string' ? written.after.issueKey : null);
  let recorded = true;
  try {
    const { entry } = await deps.ledger.append(
      row(request, approver, now, {
        event: 'execution',
        target: { project: request.projectKey, issue: issueKey },
        refSeq: approvalSeq,
        detail: executionDetail(written.result),
      }),
    );
    seqs.push(entry.seq);
    if (issueKey !== null) {
      await deps.snapshots.insert({
        id: deps.newId(),
        ledgerSeq: entry.seq,
        requestId: request.id,
        tool: call.tool,
        issueKey,
        before: loaded.prepared.before,
        after: written.after,
        createdAt: now,
        revertedSeq: null,
      });
    }
  } catch {
    recorded = false;
  }
  const closed = await deps.requests.transition(request.id, 'approved', 'executed', { executedAt: now }).catch(() => false);

  return result(
    true,
    'EXECUTED',
    recorded && closed
      ? 'Approved. The change has been made.'
      : 'Approved. The change has been made, but its execution could not be recorded in full.',
    'executed',
    { ledger: seqs },
  );
}

async function guarded(run: () => Promise<DecideResult>, payload: unknown): Promise<DecideResult> {
  try {
    return await run();
  } catch (error) {
    const requestId = z.object({ requestId: z.string() }).safeParse(payload);
    return {
      ok: false,
      code: 'ERROR',
      reason: `Clearance could not complete this (${errorCode(error)}). Reload to see the request's current state.`,
      requestId: requestId.success ? requestId.data.requestId : null,
      status: null,
      ledger: [],
    };
  }
}

export function approveRequest(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<DecideResult> {
  return guarded(async () => {
    const checked = await gate(deps, payload, caller, 'approve');
    if (!checked.ok) return checked.result;
    return approve(deps, checked.request, checked.approver, checked.note, checked.seen, checked.now);
  }, payload);
}

export function rejectRequest(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<DecideResult> {
  return guarded(async () => {
    const checked = await gate(deps, payload, caller, 'reject');
    if (!checked.ok) return checked.result;
    const { request, approver, note, now } = checked;

    const claimed = await deps.requests.transition(request.id, 'pending', 'rejected', { decidedAt: now, decidedBy: approver, decisionNote: note });
    if (!claimed) {
      const current = await deps.requests.get(request.id);
      return {
        ok: false,
        code: 'NOT_PENDING',
        reason: 'This request was decided by someone else a moment ago.',
        requestId: request.id,
        status: current?.status ?? request.status,
        ledger: [],
      };
    }
    const { entry } = await deps.ledger.append(row(request, approver, now, { event: 'rejection' }));
    return { ok: true, code: 'REJECTED', reason: 'Rejected. Nothing was changed.', requestId: request.id, status: 'rejected', ledger: [entry.seq] };
  }, payload);
}
