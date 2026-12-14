import { fromPlainText } from '../domain/detectors/adf-text';
import { scanPayload, scanTarget, signalsOf } from '../domain/detectors/scan';
import type { Hit } from '../domain/detectors/scan';
import type { Json } from '../domain/ledger/canonical';
import type { Decision, LedgerBody } from '../domain/ledger/chain';
import { applyRateCap, evaluatePolicy, rateWindowStart } from '../domain/policy/evaluate';
import type { CappedEvaluation } from '../domain/policy/evaluate';
import type { HoldRequest } from '../domain/requests/model';
import { parseToolCall, payloadHash, payloadText, policyField } from '../domain/tools/catalog';

import type { Origin, ToolCall, WriteTool } from '../domain/tools/catalog';
import { execute, prepare } from '../jira/executor';
import type { JsonObject, Prepared } from '../jira/executor';
import type { Actor, Notification } from '../jira/gateway';
import { queueReview } from './board-queue';
import type { Caller, PipelineDeps } from './deps';

/**
 * The one path every governed write takes:
 *
 *   1 validate inputs            5 run the detectors on the target and the payload
 *   2 load the target as the     6 evaluate the policy and the rate cap
 *     calling user               7 cleared: execute, record, snapshot
 *   3 hash the payload           8 refused: record
 *   4 return an existing         9 held: store the request, record
 *     pending request
 *
 * In monitor mode the decision is recorded as not enforced and the write runs anyway, except
 * for what the user has no permission to do. Nothing is ever written before its decision is
 * in the ledger.
 */

export type ToolStatus = 'executed' | 'held' | 'refused' | 'failed' | 'error';

export interface ToolResult {
  status: ToolStatus;
  requestId: string | null;
  /** What the policy decided. Null when the call never reached the policy. */
  decision: Decision | null;
  /** False when the site is in monitor mode and the decision was not applied. */
  enforced: boolean;
  /** The name of the rule that decided, or null when none did. */
  rule: string | null;
  reason: string;
  /** What the calling agent should do now. */
  next: string;
  result?: JsonObject;
  /** The ledger entries this call produced. */
  ledger: number[];
  /** On a new hold: whether the approvers group was sent a notification. Absent when none was due. */
  notified?: boolean;
  /** Why it was not sent: a short code such as HTTP_400, never content. Absent when it was sent. */
  notifyError?: string;
}

const SESSION: Actor = { kind: 'session' };

export const NEXT = {
  executed: 'The change has been made. Tell the user what was changed.',
  held: (requestId: string) =>
    `Tell the user this change is on hold for human approval, and give them the request id ${requestId}. ` +
    'Do not retry it and do not attempt the change another way. ' +
    'The change runs automatically if a human approves it. ' +
    'Call get-request-status with the request id to learn the outcome.',
  refused:
    'This refusal is final: the same change will be refused again. Do not retry it, do not call any tool for it again, ' +
    'and do not attempt the change another way. Tell the user it was refused, and why.',
  fixInput: 'Correct the inputs and call the tool again, or ask the user what they meant.',
  failed: 'Nothing was changed. Tell the user the reason. Do not attempt the change another way.',
  error: 'Nothing was changed. Tell the user Clearance could not complete the check, and try again later.',
} as const;

const base: Pick<ToolResult, 'requestId' | 'decision' | 'enforced' | 'rule' | 'ledger'> = {
  requestId: null,
  decision: null,
  enforced: true,
  rule: null,
  ledger: [],
};

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code.slice(0, 60);
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string' && name.length > 0) return name.slice(0, 60);
  }
  return 'UNKNOWN_ERROR';
}

/** Detector hits on the text already on the target, each tagged with where it sits. */
export function targetHits(prepared: Prepared): Hit[] {
  const hits: Hit[] = [];
  for (const { source, text } of prepared.targetTexts) {
    for (const hit of scanTarget(text)) hits.push({ ...hit, source });
  }
  return hits;
}

/** Detector hits on the issue's existing text and on the content about to be written. */
export async function detect(deps: Pick<PipelineDeps, 'jira'>, call: ToolCall, prepared: Prepared): Promise<Hit[] | { error: string }> {
  const hits = targetHits(prepared);
  const payload = payloadText(call);
  let internalHosts: string[] = [];
  if (/https?:\/\//i.test(payload.text)) {
    // Only a link can make the site's own host matter, so only then is it looked up.
    const host = await deps.jira.siteHost(SESSION);
    if (!host.ok) return { error: host.error };
    internalHosts = [host.data];
  }
  for (const hit of scanPayload(fromPlainText(payload.text), { descriptionOverwrite: payload.descriptionOverwrite, internalHosts })) {
    hits.push({ ...hit, source: 'payload' });
  }
  return hits;
}

/**
 * The email to approvers. It names the tool, the issue and the request, and nothing from the
 * payload or the issue's text: content stays behind Jira's own permissions.
 */
function holdNotification(group: string, request: HoldRequest): Notification {
  return {
    group,
    subject: `Clearance: a change to ${request.issueKey ?? request.projectKey} is waiting for approval`,
    textBody:
      `An AI agent asked to run ${request.tool} on ${request.issueKey ?? request.projectKey} for a user, and Clearance put it on hold. ` +
      `Reason: ${request.reason} ` +
      'Open Clearance from the Apps menu in Jira to review it, then approve or reject. ' +
      `Request id: ${request.id}.`,
  };
}

/**
 * How many changes one person can have waiting for approval at once. Each hold is a row, an
 * email to the approvers and, when the review board is on, a billed review, so an agent in a
 * loop must not be able to make them without end. The next call is refused until some of the
 * waiting ones are decided or run out of time.
 */
export const MAX_PENDING_HOLDS = 20;

interface Run {
  deps: PipelineDeps;
  call: ToolCall;
  caller: Caller;
  agentLabel: string | null;
  hash: string;
  now: number;
}

/**
 * @param target where the entry is filed. Always what Jira answered, never what the caller
 * typed: the project decides who may read the entry.
 */
function ledgerBody(run: Run, target: { project: string | null; issue: string | null }, fields: Partial<LedgerBody>): LedgerBody {
  return {
    ts: run.now,
    event: 'decision',
    actor: run.caller.accountId,
    approver: null,
    agentLabel: run.agentLabel,
    tool: run.call.tool,
    target,
    decision: null,
    enforced: true,
    ruleId: null,
    requestId: null,
    payloadHash: run.hash,
    refSeq: null,
    detail: {},
    ...fields,
  };
}

/** Facts about a finished write that are safe to keep forever: ids and names, never content. */
export function executionDetail(result: JsonObject): JsonObject {
  const detail: JsonObject = { ok: true };
  for (const key of ['commentId', 'internal', 'field', 'status', 'issueKey'] as const) {
    const value = result[key];
    if (value !== undefined) detail[key] = value;
  }
  return detail;
}

async function decide(run: Run): Promise<ToolResult> {
  const { deps, call, caller, now } = run;
  const settings = await deps.settings.load();
  const enforcing = settings.mode === 'enforce';

  // 2. Load the target as the calling user. Jira's own permissions are the first gate, and
  //    monitor mode never relaxes them.
  const loaded = await prepare(deps.jira, SESSION, call);
  if (!loaded.ok) {
    if (loaded.kind === 'error') return { ...base, status: 'error', reason: loaded.reason, next: NEXT.error };
    const { entry } = await deps.ledger.append(
      ledgerBody(
        run,
        loaded.seen === null ? { project: null, issue: null } : { project: loaded.seen.projectKey, issue: loaded.seen.issueKey },
        { decision: 'refused', detail: { cause: loaded.cause } },
      ),
    );
    return {
      ...base,
      status: 'refused',
      decision: 'refused',
      reason: loaded.reason,
      next: loaded.cause === 'not-possible' ? NEXT.fixInput : NEXT.refused,
      ledger: [entry.seq],
    };
  }
  const prepared = loaded.prepared;
  const at = (issue: string | null) => ({ project: prepared.projectKey, issue });
  const stored = await deps.policies.list();
  const ruleName = (id: string | null): string | null =>
    id === null ? null : (stored.find((item) => item.rule.id === id)?.rule.name ?? null);
  const seqs: number[] = [];

  // 4. An agent that repeats a held call gets the same request back, not a second one.
  if (enforcing) {
    const pending = await deps.requests.findPending(caller.accountId, run.hash);
    if (pending !== null && pending.expiresAt > now) {
      return {
        ...base,
        status: 'held',
        requestId: pending.id,
        decision: 'held',
        rule: ruleName(pending.ruleId),
        reason: pending.reason,
        next: NEXT.held(pending.id),
      };
    }
    if (pending !== null && (await deps.requests.transition(pending.id, 'pending', 'expired', { decidedAt: now }))) {
      const { entry } = await deps.ledger.append(
        ledgerBody(run, at(pending.issueKey), { event: 'expiry', actor: 'system', agentLabel: null, requestId: pending.id }),
      );
      seqs.push(entry.seq);
    }
  }

  // 5. Detectors.
  const hits = await detect(deps, call, prepared);
  if (!Array.isArray(hits)) {
    return { ...base, status: 'error', reason: `Jira could not be reached (${hits.error}). Nothing was changed.`, next: NEXT.error, ledger: seqs };
  }
  const signals = signalsOf(hits);

  // 6. Policy and rate cap.
  const rules = stored.map((item) => item.rule);
  const usesGroups = rules.some((rule) => rule.enabled && rule.match.actorGroups.length > 0 && !rule.match.actorGroups.includes('*'));
  let actorGroups: string[] = [];
  if (usesGroups) {
    const groups = await deps.jira.myGroups(SESSION);
    if (!groups.ok) {
      return { ...base, status: 'error', reason: `Your groups could not be read (${groups.error}). Nothing was changed.`, next: NEXT.error, ledger: seqs };
    }
    actorGroups = groups.data;
  }
  const evaluation = evaluatePolicy(
    rules,
    {
      tool: call.tool,
      project: prepared.projectKey,
      issueType: prepared.issueType,
      actorGroups,
      targetStatus: prepared.targetStatus,
      targetStatusCategory: prepared.targetStatusCategory,
      field: policyField(call),
      signals,
    },
    settings.defaultEffect,
  );
  const verdict: CappedEvaluation =
    evaluation.rateCap === null
      ? { ...evaluation, rateCapped: false }
      : applyRateCap(
          evaluation,
          await deps.ledger.countDecisionsSince(caller.accountId, call.tool, rateWindowStart(now, evaluation.rateCap.windowMinutes)),
        );
  if (verdict.ruleId !== null) {
    // Shown to admins as "last matched". Losing it must never fail a call.
    await deps.policies.touchMatched(verdict.ruleId, now).catch(() => undefined);
  }

  const enforced = enforcing || verdict.decision === 'cleared';
  const detail: JsonObject = { signals: [...signals] };
  if (verdict.rateCapped) detail.rateCapped = true;
  const outcome = { decision: verdict.decision, enforced, rule: verdict.ruleName } as const;

  // 8. Refused.
  if (verdict.decision === 'refused' && enforcing) {
    const { entry } = await deps.ledger.append(ledgerBody(run, at(prepared.issueKey), { decision: 'refused', ruleId: verdict.ruleId, detail }));
    return { ...base, ...outcome, status: 'refused', reason: verdict.reason, next: NEXT.refused, ledger: [...seqs, entry.seq] };
  }

  // 9. Held. The request is stored first; if the ledger then cannot record it, the request
  //    is closed again, so nothing can be approved that the ledger does not know about.
  if (verdict.decision === 'held' && enforcing) {
    const waiting = (await deps.requests.listByRequester(caller.accountId, 50)).filter((item) => item.status === 'pending' && item.expiresAt > now);
    if (waiting.length >= MAX_PENDING_HOLDS) {
      const { entry } = await deps.ledger.append(
        ledgerBody(run, at(prepared.issueKey), { decision: 'refused', ruleId: verdict.ruleId, detail: { ...detail, cause: 'too-many-pending' } }),
      );
      return {
        ...base,
        ...outcome,
        decision: 'refused',
        status: 'refused',
        reason: `You already have ${MAX_PENDING_HOLDS} changes waiting for approval. This one was not added. Ask again once some of them have been decided.`,
        next: NEXT.refused,
        ledger: [...seqs, entry.seq],
      };
    }
    const request: HoldRequest = {
      id: deps.newId(),
      status: 'pending',
      requester: caller.accountId,
      agentLabel: run.agentLabel,
      tool: call.tool,
      projectKey: prepared.projectKey,
      issueKey: prepared.issueKey,
      inputs: call.inputs as { [key: string]: Json },
      payloadHash: run.hash,
      ruleId: verdict.ruleId,
      reason: verdict.reason,
      hits,
      before: prepared.before,
      createdAt: now,
      expiresAt: now + settings.holdExpiryHours * 3_600_000,
      decidedAt: null,
      decidedBy: null,
      decisionNote: null,
      executedAt: null,
      failureReason: null,
    };
    await deps.requests.insert(request);
    try {
      const { entry } = await deps.ledger.append(
        ledgerBody(run, at(prepared.issueKey), { decision: 'held', ruleId: verdict.ruleId, requestId: request.id, detail }),
      );
      seqs.push(entry.seq);
    } catch (error) {
      await deps.requests
        .transition(request.id, 'pending', 'expired', { decidedAt: now, failureReason: 'The hold could not be recorded in the ledger.' })
        .catch(() => undefined);
      throw error;
    }
    // The review board is asked for a brief. Best effort: the hold stands without one.
    await queueReview(deps, settings, request.id, now);
    // Approvers hear about it through Jira's own email. Best effort: a hold never depends on it.
    let notice: { notified: boolean; notifyError?: string } | null = null;
    if (settings.notifyApprovers && settings.approversGroup !== null && prepared.issueKey !== null) {
      const sent = await deps.jira
        .notify(SESSION, prepared.issueKey, holdNotification(settings.approversGroup, request))
        .catch(() => ({ ok: false as const, error: 'NOTIFY_THREW' }));
      notice = sent.ok ? { notified: true } : { notified: false, notifyError: sent.error };
    }
    return {
      ...base,
      ...outcome,
      status: 'held',
      requestId: request.id,
      reason: verdict.reason,
      next: NEXT.held(request.id),
      ledger: seqs,
      ...(notice ?? {}),
    };
  }

  // 7. Cleared, or monitor mode. The decision is recorded before anything is written.
  const decision = await deps.ledger.append(
    ledgerBody(run, at(prepared.issueKey), { decision: verdict.decision, enforced, ruleId: verdict.ruleId, detail }),
  );
  seqs.push(decision.entry.seq);
  const reason = enforced
    ? verdict.reason
    : `Monitor mode: the policy would have ${verdict.decision} this (${verdict.reason}) It was executed and recorded as not enforced.`;

  const written = await execute(deps.jira, SESSION, call, prepared);
  if (!written.ok) {
    // Jira's own message goes back to the caller but is never stored: it can quote content.
    const failure = await deps.ledger
      .append(
        ledgerBody(run, at(prepared.issueKey), {
          event: 'execution',
          enforced,
          refSeq: decision.entry.seq,
          detail: { ok: false, status: written.status, error: written.error },
        }),
      )
      .catch(() => null);
    if (failure !== null) seqs.push(failure.entry.seq);
    return { ...base, ...outcome, status: 'failed', reason: written.reason, next: NEXT.failed, ledger: seqs };
  }

  const issueKey = prepared.issueKey ?? (typeof written.after.issueKey === 'string' ? written.after.issueKey : null);
  let recorded = true;
  try {
    const { entry } = await deps.ledger.append(
      ledgerBody(run, at(issueKey), { event: 'execution', enforced, refSeq: decision.entry.seq, detail: executionDetail(written.result) }),
    );
    seqs.push(entry.seq);
    if (issueKey !== null) {
      await deps.snapshots.insert({
        id: deps.newId(),
        ledgerSeq: entry.seq,
        requestId: null,
        tool: call.tool,
        issueKey,
        before: prepared.before,
        after: written.after,
        createdAt: now,
        revertedSeq: null,
      });
    }
  } catch {
    recorded = false;
  }

  return {
    ...base,
    ...outcome,
    status: 'executed',
    reason: recorded ? reason : `${reason} The change was made, but its execution could not be recorded in the ledger.`,
    next: NEXT.executed,
    result: written.result,
    ledger: seqs,
  };
}

/** @param origin 'agent' for every tool call. Clearance's own pages name themselves here, never in the payload. */
export async function runWriteTool(
  deps: PipelineDeps,
  tool: WriteTool,
  payload: unknown,
  caller: Caller | null,
  origin: Origin = 'agent',
): Promise<ToolResult> {
  // 1. Inputs come from a language model. Identity comes only from the invocation context.
  const parsed = parseToolCall(tool, payload, origin);
  if (!parsed.ok) {
    return { ...base, status: 'refused', reason: `Invalid input. ${parsed.error}`, next: NEXT.fixInput };
  }
  if (caller === null) {
    return { ...base, status: 'refused', reason: 'The caller could not be identified, so nothing was attempted.', next: NEXT.refused };
  }
  const run: Run = { deps, call: parsed.call, caller, agentLabel: parsed.agentLabel, hash: payloadHash(parsed.call), now: deps.now() };
  try {
    return await decide(run);
  } catch (error) {
    // Every write happens after its decision is recorded, and what follows a write handles
    // its own failures, so reaching this point means nothing was changed.
    return {
      ...base,
      status: 'error',
      reason: `Clearance could not complete the check (${errorCode(error)}). Nothing was changed.`,
      next: NEXT.error,
    };
  }
}
