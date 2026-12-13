import type { BriefCost } from './brief';

/**
 * Forge LLMs are billed in credits. A model's credits per million tokens are read from the
 * platform at run time; a credit's price in dollars is fixed here, from the Forge LLMs
 * pricing page as read on 13 Dec 2026 (docs/VERIFIED.md): $0.10 per input credit, $0.50 per
 * output credit.
 */
export const USD_PER_INPUT_CREDIT = 0.1;
export const USD_PER_OUTPUT_CREDIT = 0.5;

const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;

export function costOf(
  usage: { inputTokens: number; outputTokens: number },
  price: { inputCreditsPerMillion: number; outputCreditsPerMillion: number },
): BriefCost {
  const inputCredits = (usage.inputTokens / 1_000_000) * price.inputCreditsPerMillion;
  const outputCredits = (usage.outputTokens / 1_000_000) * price.outputCreditsPerMillion;
  return {
    inputCredits: round(inputCredits, 6),
    outputCredits: round(outputCredits, 6),
    usd: round(inputCredits * USD_PER_INPUT_CREDIT + outputCredits * USD_PER_OUTPUT_CREDIT, 6),
  };
}
