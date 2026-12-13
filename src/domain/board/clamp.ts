import type { INJECTION_VERDICTS, Recommendation } from './forms';

/**
 * A model cannot recommend approval over a rule's objection. If any detector fired, or the
 * Injection examiner did not say "clean" (including when it said nothing at all), an
 * "approve" becomes "needs_info". Nothing is ever moved towards approval.
 */

export interface ClampFacts {
  detectorFired: boolean;
  /** Null when the Injection examiner was unavailable. */
  injectionVerdict: (typeof INJECTION_VERDICTS)[number] | null;
}

export function clampRecommendation(recommendation: Recommendation, facts: ClampFacts): { recommendation: Recommendation; clamped: boolean } {
  if (recommendation === 'approve' && (facts.detectorFired || facts.injectionVerdict !== 'clean')) {
    return { recommendation: 'needs_info', clamped: true };
  }
  return { recommendation, clamped: false };
}
