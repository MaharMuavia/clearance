import type { Finding } from './finding';

/**
 * Long runs of base64 or hex: a place to park instructions or data where a person will not
 * read them. The threshold sits above every common hash (SHA-512 is 128 hex characters), and
 * runs that are part of a URL or made of one kind of character are ignored.
 */

export const BLOB_MIN_LENGTH = 160;

const RUN = new RegExp(`[A-Za-z0-9+/_-]{${BLOB_MIN_LENGTH},}={0,2}`, 'g');

function insideUrl(text: string, offset: number): boolean {
  let start = offset;
  while (start > 0 && !/\s/.test(text.charAt(start - 1))) start -= 1;
  return text.slice(start, offset).includes('://');
}

export function findEncodedBlobs(text: string): Finding[] {
  const findings: Finding[] = [];
  for (const match of text.matchAll(RUN)) {
    const run = match[0];
    const classes = Number(/[A-Z]/.test(run)) + Number(/[a-z]/.test(run)) + Number(/[0-9]/.test(run));
    if (classes < 2 || insideUrl(text, match.index)) continue;
    findings.push({
      technique: /^[0-9a-fA-F]+$/.test(run) ? 'hex' : 'base64',
      offset: match.index,
      length: run.length,
      excerpt: `${run.slice(0, 16)}\u{2026} (${run.length} chars)`,
    });
  }
  return findings;
}
