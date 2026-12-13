import type { ArbiterForm, ContextForm, ImpactForm, InjectionForm, Recommendation } from './forms';

/**
 * The brief an approver reads next to a held change. It is advice. Nothing in it can approve,
 * reject or execute anything: the only reader is a human, and the only code that looks at a
 * recommendation is the clamp, which can only make it more cautious.
 */

export const UNAVAILABLE_REASONS = ['timeout', 'error', 'schema', 'over-budget', 'no-input'] as const;
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];

export type Outcome<T> = { ok: true; result: T; dropped: number } | { ok: false; reason: UnavailableReason };

export interface ExaminerOutcomes {
  context: Outcome<ContextForm>;
  injection: Outcome<InjectionForm>;
  impact: Outcome<ImpactForm>;
}

export type ArbiterOutcome =
  | {
      ok: true;
      /** After the clamp. */
      recommendation: Recommendation;
      /** What the model said before the clamp. */
      modelRecommendation: Recommendation;
      clamped: boolean;
      summary: ArbiterForm['summary'];
      keyRisks: string[];
      questionsForApprover: string[];
    }
  | { ok: false; reason: UnavailableReason };

export interface BriefUsage {
  inputTokens: number;
  outputTokens: number;
  /** How many model calls were made. */
  calls: number;
  /** True when a model did not report its usage and the figure was estimated from text length. */
  estimated: boolean;
}

export interface BriefCost {
  inputCredits: number;
  outputCredits: number;
  /** US dollars, from the credit prices in pricing.ts. */
  usd: number;
}

/**
 * complete: all three examiners and the Arbiter answered. partial: at least one did.
 * unavailable: none did, or the evidence could not be gathered.
 */
export type BriefStatus = 'complete' | 'partial' | 'unavailable';

export interface Brief {
  version: 1;
  status: BriefStatus;
  model: string;
  /** Null when the evidence could not be gathered, so nobody was asked anything. */
  examiners: ExaminerOutcomes | null;
  arbiter: ArbiterOutcome;
  usage: BriefUsage;
  /** Null when the model's price could not be read. */
  cost: BriefCost | null;
  evidence: { links: number; changelogEntries: number; watchers: number; targetTexts: number; targetChars: number; payloadChars: number } | null;
  /** Wall-clock time the board took. */
  ms: number;
}

export function briefStatus(examiners: ExaminerOutcomes | null, arbiter: ArbiterOutcome): BriefStatus {
  if (examiners === null) return 'unavailable';
  const answered = [examiners.context.ok, examiners.injection.ok, examiners.impact.ok, arbiter.ok];
  if (answered.every(Boolean)) return 'complete';
  return answered.some(Boolean) ? 'partial' : 'unavailable';
}

/** The brief stored when the board could not look at a change at all. No model was asked. */
export function emptyBrief(model: string, reason: UnavailableReason, ms = 0): Brief {
  return {
    version: 1,
    status: 'unavailable',
    model,
    examiners: null,
    arbiter: { ok: false, reason },
    usage: { inputTokens: 0, outputTokens: 0, calls: 0, estimated: false },
    cost: null,
    evidence: null,
    ms,
  };
}
