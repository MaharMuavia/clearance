import type { Decision } from '../ledger/chain';
import type { SignalName } from '../signals';
import type { Effect, RateCap, Rule, RuleMatch } from './model';

/** The facts about one tool call that a rule can match on. */
export interface PolicyCall {
  tool: string;
  project: string;
  issueType: string | null;
  /** Names of the groups the calling user belongs to. */
  actorGroups: readonly string[];
  /** For transitions: the status the issue would move to. */
  targetStatus: string | null;
  targetStatusCategory: string | null;
  /** For field updates: the field being changed. */
  field: string | null;
  signals: readonly SignalName[];
}

export type MatchField = keyof RuleMatch;

export type TraceStep =
  | { ruleId: string; ruleName: string; outcome: 'disabled' }
  | { ruleId: string; ruleName: string; outcome: 'no-match'; failedOn: MatchField }
  | { ruleId: string; ruleName: string; outcome: 'match' };

export interface Evaluation {
  effect: Effect;
  decision: Decision;
  /** Null when no rule matched and the site default applied. */
  ruleId: string | null;
  ruleName: string | null;
  reason: string;
  rateCap: RateCap | null;
  /** Every rule considered, in evaluation order, ending at the match. */
  trace: TraceStep[];
}

export interface CappedEvaluation extends Evaluation {
  rateCapped: boolean;
}

const DECISION_FOR: Record<Effect, Decision> = { allow: 'cleared', hold: 'held', refuse: 'refused' };

const normalise = (value: string): string => value.trim().toLowerCase();

/** "*" or an empty list accepts anything; otherwise the value must be listed. */
function accepts(allowed: readonly string[], value: string | null): boolean {
  if (allowed.length === 0 || allowed.includes('*')) return true;
  if (value === null) return false;
  const wanted = normalise(value);
  return allowed.some((item) => normalise(item) === wanted);
}

function acceptsAny(allowed: readonly string[], values: readonly string[]): boolean {
  if (allowed.length === 0 || allowed.includes('*')) return true;
  return values.some((value) => accepts(allowed, value));
}

function firstFailure(match: RuleMatch, call: PolicyCall): MatchField | null {
  if (!accepts(match.tools, call.tool)) return 'tools';
  if (!accepts(match.projects, call.project)) return 'projects';
  if (!accepts(match.issueTypes, call.issueType)) return 'issueTypes';
  if (!acceptsAny(match.actorGroups, call.actorGroups)) return 'actorGroups';
  if (!accepts(match.targetStatuses, call.targetStatus)) return 'targetStatuses';
  if (!accepts(match.targetStatusCategories, call.targetStatusCategory)) return 'targetStatusCategories';
  if (!accepts(match.fields, call.field)) return 'fields';
  if (match.signals.length > 0 && !match.signals.some((signal) => call.signals.includes(signal))) return 'signals';
  return null;
}

/** Lowest priority number first; ties are broken by id so the order never depends on storage. */
export function orderRules(rules: readonly Rule[]): Rule[] {
  return [...rules].sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function evaluatePolicy(rules: readonly Rule[], call: PolicyCall, defaultEffect: Effect): Evaluation {
  const trace: TraceStep[] = [];
  for (const rule of orderRules(rules)) {
    const step = { ruleId: rule.id, ruleName: rule.name };
    if (!rule.enabled) {
      trace.push({ ...step, outcome: 'disabled' });
      continue;
    }
    const failedOn = firstFailure(rule.match, call);
    if (failedOn !== null) {
      trace.push({ ...step, outcome: 'no-match', failedOn });
      continue;
    }
    trace.push({ ...step, outcome: 'match' });
    return {
      effect: rule.effect,
      decision: DECISION_FOR[rule.effect],
      ruleId: rule.id,
      ruleName: rule.name,
      reason: rule.reason,
      rateCap: rule.rateCap,
      trace,
    };
  }
  return {
    effect: defaultEffect,
    decision: DECISION_FOR[defaultEffect],
    ruleId: null,
    ruleName: null,
    reason: `No rule matched, so the site default (${defaultEffect}) applies.`,
    rateCap: null,
    trace,
  };
}

/** Start of the sliding window that ends at `now` (both epoch milliseconds). */
export function rateWindowStart(now: number, windowMinutes: number): number {
  return now - windowMinutes * 60_000;
}

/**
 * Applies the matched rule's rate cap.
 *
 * @param usedInWindow how many calls by this caller for this tool the ledger already holds
 *   inside the rule's window, not counting the current one.
 */
export function applyRateCap(evaluation: Evaluation, usedInWindow: number): CappedEvaluation {
  const cap = evaluation.rateCap;
  if (cap === null || usedInWindow < cap.max) return { ...evaluation, rateCapped: false };
  return {
    ...evaluation,
    effect: 'refuse',
    decision: 'refused',
    reason: `Rate cap reached: at most ${cap.max} calls every ${cap.windowMinutes} minutes under this rule.`,
    rateCapped: true,
  };
}
