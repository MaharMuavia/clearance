import { signalsOf } from '../domain/detectors/scan';
import type { Decision } from '../domain/ledger/chain';
import { applyRateCap, evaluatePolicy, rateWindowStart } from '../domain/policy/evaluate';
import type { MatchField, TraceStep } from '../domain/policy/evaluate';
import { parseRule } from '../domain/policy/model';
import { parseToolCall, payloadHash, policyField } from '../domain/tools/catalog';
import type { WriteTool } from '../domain/tools/catalog';
import { prepare } from '../jira/executor';
import type { Actor } from '../jira/gateway';
import type { Caller, PipelineDeps } from './deps';
import { detect } from './run';

/**
 * A rehearsal of the pipeline: the same validation, the same read of the target as the
 * caller, the same detectors and the same policy evaluation, and then it stops. Nothing is
 * written to Jira, no request is stored, and no ledger entry is made.
 *
 * A draft rule can be tried along with the stored ones: it takes the place of the stored
 * rule with its id, or joins them when it is new.
 */

const SESSION: Actor = { kind: 'session' };
const DRAFT_ID = 'draft';

export type DraftOutcome =
  | { outcome: 'match' | 'disabled' }
  | { outcome: 'no-match'; failedOn: MatchField }
  /** A rule earlier in the order decided the call, so the draft was never asked. */
  | { outcome: 'not-reached' };

export type DryRun =
  | { ok: false; code: 'INVALID_INPUT' | 'ERROR'; reason: string }
  | {
      ok: true;
      code: 'DRY_RUN';
      decision: Decision;
      /** permission: Jira would not let this user do it, so the policy was never asked. */
      decidedBy: 'permission' | 'policy';
      /** False when the site is in monitor mode and a hold or refusal would not be applied. */
      enforced: boolean;
      rule: string | null;
      ruleId: string | null;
      reason: string;
      rateCapped: boolean;
      signals: string[];
      /** What the detectors found. The excerpts come from text this user can read in Jira. */
      hits: Array<{ signal: string; technique: string; source: string | null; excerpt: string }>;
      /** Every rule considered, in order, ending at the one that matched. */
      trace: TraceStep[];
      draft: DraftOutcome | null;
      /** A pending request by this user for exactly this change, which a live run would return. */
      existingRequestId: string | null;
      target: { projectKey: string | null; issueKey: string | null; issueType: string | null };
    };

export async function dryRun(deps: PipelineDeps, tool: WriteTool, inputs: unknown, draft: unknown, caller: Caller): Promise<DryRun> {
  const parsed = parseToolCall(tool, inputs);
  if (!parsed.ok) return { ok: false, code: 'INVALID_INPUT', reason: `Invalid input. ${parsed.error}` };
  const call = parsed.call;

  let draftRule = null;
  if (draft !== undefined && draft !== null) {
    const given = typeof draft === 'object' ? (draft as { id?: unknown }).id : undefined;
    const withId = { ...(draft as object), id: typeof given === 'string' && given.trim() !== '' ? given : DRAFT_ID };
    const rule = parseRule(withId);
    if (!rule.ok) return { ok: false, code: 'INVALID_INPUT', reason: `The draft rule is not valid. ${rule.error}` };
    draftRule = rule.rule;
  }

  const settings = await deps.settings.load();
  const enforcing = settings.mode === 'enforce';
  const loaded = await prepare(deps.jira, SESSION, call);
  if (!loaded.ok) {
    if (loaded.kind === 'error') return { ok: false, code: 'ERROR', reason: loaded.reason };
    return {
      ok: true,
      code: 'DRY_RUN',
      decision: 'refused',
      decidedBy: 'permission',
      enforced: true,
      rule: null,
      ruleId: null,
      reason: loaded.reason,
      rateCapped: false,
      signals: [],
      hits: [],
      trace: [],
      draft: null,
      existingRequestId: null,
      target: { projectKey: null, issueKey: null, issueType: null },
    };
  }
  const prepared = loaded.prepared;

  const hits = await detect(deps, call, prepared);
  if (!Array.isArray(hits)) return { ok: false, code: 'ERROR', reason: `Jira could not be reached (${hits.error}).` };
  const signals = signalsOf(hits);

  const stored = (await deps.policies.list()).map((item) => item.rule);
  const rules = draftRule === null ? stored : [...stored.filter((rule) => rule.id !== draftRule.id), draftRule];
  const usesGroups = rules.some((rule) => rule.enabled && rule.match.actorGroups.length > 0 && !rule.match.actorGroups.includes('*'));
  let actorGroups: string[] = [];
  if (usesGroups) {
    const groups = await deps.jira.myGroups(SESSION);
    if (!groups.ok) return { ok: false, code: 'ERROR', reason: `Your groups could not be read (${groups.error}).` };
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
  const now = deps.now();
  const verdict =
    evaluation.rateCap === null
      ? { ...evaluation, rateCapped: false }
      : applyRateCap(evaluation, await deps.ledger.countDecisionsSince(caller.accountId, call.tool, rateWindowStart(now, evaluation.rateCap.windowMinutes)));

  let draftOutcome: DraftOutcome | null = null;
  if (draftRule !== null) {
    const step = verdict.trace.find((item) => item.ruleId === draftRule.id);
    draftOutcome = step === undefined ? { outcome: 'not-reached' } : step.outcome === 'no-match' ? { outcome: 'no-match', failedOn: step.failedOn } : { outcome: step.outcome };
  }
  const pending = enforcing ? await deps.requests.findPending(caller.accountId, payloadHash(call)) : null;

  return {
    ok: true,
    code: 'DRY_RUN',
    decision: verdict.decision,
    decidedBy: 'policy',
    enforced: enforcing || verdict.decision === 'cleared',
    rule: verdict.ruleName,
    ruleId: verdict.ruleId,
    reason: verdict.reason,
    rateCapped: verdict.rateCapped,
    signals: [...signals],
    hits: hits.map((hit) => ({ signal: hit.signal, technique: hit.technique, source: hit.source ?? null, excerpt: hit.excerpt })),
    trace: verdict.trace,
    draft: draftOutcome,
    existingRequestId: pending !== null && pending.expiresAt > now ? pending.id : null,
    target: { projectKey: prepared.projectKey, issueKey: prepared.issueKey, issueType: prepared.issueType },
  };
}
