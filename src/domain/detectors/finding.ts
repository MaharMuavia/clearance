/** One thing a detector noticed: where it is, how it was recognised, and a short safe excerpt. */
export interface Finding {
  technique: string;
  /** UTF-16 offset into the scanned text. */
  offset: number;
  length: number;
  /** What to show a reviewer. Never longer than EXCERPT_LIMIT, and never a secret. */
  excerpt: string;
}

export const EXCERPT_LIMIT = 120;

export function clip(value: string, limit: number = EXCERPT_LIMIT): string {
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}\u{2026}`;
}

/** Sorts by position and drops findings that overlap an earlier one. */
export function withoutOverlaps(findings: Finding[]): Finding[] {
  const sorted = [...findings].sort((a, b) => a.offset - b.offset || b.length - a.length);
  const kept: Finding[] = [];
  let end = -1;
  for (const finding of sorted) {
    if (finding.offset < end) continue;
    kept.push(finding);
    end = finding.offset + finding.length;
  }
  return kept;
}
