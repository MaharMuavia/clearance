/**
 * The per-hold token budget. Tokens are estimated before a call (three characters to a
 * token, which over-counts ordinary English) and counted exactly after it, from the usage
 * the model reports. An examiner whose share is too small to be useful is not called at all.
 */

export const OUTPUT_TOKENS = { examiner: 700, arbiter: 500 } as const;

/** The fixed instructions and the facts around the data, in tokens, rounded up generously. */
const EXAMINER_OVERHEAD_TOKENS = 900;
/** Below this much data an examiner would be guessing. */
const MIN_DATA_CHARS = 600;
/** The examiners share this part of the budget; the rest is kept for the Arbiter. */
const EXAMINER_SHARE = 0.8;
const EXAMINERS = 3;
const CHARS_PER_TOKEN = 3;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** How many characters of evidence one examiner may be sent, or null when it must not run. */
export function examinerDataChars(budgetTokens: number): number | null {
  const share = Math.floor((budgetTokens * EXAMINER_SHARE) / EXAMINERS);
  const chars = (share - OUTPUT_TOKENS.examiner - EXAMINER_OVERHEAD_TOKENS) * CHARS_PER_TOKEN;
  return chars >= MIN_DATA_CHARS ? chars : null;
}
