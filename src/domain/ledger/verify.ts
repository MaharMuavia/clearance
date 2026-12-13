import { GENESIS_HASH, recordHash } from './chain';
import type { ChainHead, StoredEntry } from './chain';

/**
 * Walks the chain in order and reports the first broken link.
 *
 * - seq-gap: an entry is missing, duplicated or out of order.
 * - prev-hash-mismatch: the entry does not link to the one before it (an earlier entry was
 *   rewritten together with its own hash, or this entry was moved).
 * - hash-mismatch: the entry's stored content no longer produces its stored hash.
 *
 * What this cannot detect is a rewrite of the entire chain from some point to the head.
 * That is what checkpoints kept outside the app are for (see checkpoint.ts).
 */

export interface ChainBreak {
  /** The seq of the entry at which the problem was observed. */
  seq: number;
  reason: 'seq-gap' | 'prev-hash-mismatch' | 'hash-mismatch';
  expected: string;
  found: string;
}

export type VerifyResult =
  | { ok: true; checked: number; head: ChainHead | null }
  | { ok: false; checked: number; break: ChainBreak };

export interface ChainVerifier {
  /** Feeds the next page of entries, in ascending seq order. Returns the break, if one is known. */
  feed(entries: readonly StoredEntry[]): ChainBreak | null;
  result(): VerifyResult;
}

export function createChainVerifier(): ChainVerifier {
  let head: ChainHead | null = null;
  let checked = 0;
  let broken: ChainBreak | null = null;

  function check(entry: StoredEntry): ChainBreak | null {
    const expectedSeq = head === null ? 1 : head.seq + 1;
    if (entry.seq !== expectedSeq) {
      return { seq: entry.seq, reason: 'seq-gap', expected: String(expectedSeq), found: String(entry.seq) };
    }
    const expectedPrev = head === null ? GENESIS_HASH : head.hash;
    if (entry.prevHash !== expectedPrev) {
      return { seq: entry.seq, reason: 'prev-hash-mismatch', expected: expectedPrev, found: entry.prevHash };
    }
    const expectedHash = recordHash(entry.prevHash, entry);
    if (entry.hash !== expectedHash) {
      return { seq: entry.seq, reason: 'hash-mismatch', expected: expectedHash, found: entry.hash };
    }
    return null;
  }

  return {
    feed(entries) {
      if (broken !== null) return broken;
      for (const entry of entries) {
        broken = check(entry);
        if (broken !== null) return broken;
        head = { seq: entry.seq, hash: entry.hash };
        checked += 1;
      }
      return null;
    },
    result() {
      return broken === null ? { ok: true, checked, head } : { ok: false, checked, break: broken };
    },
  };
}

export function verifyChain(entries: readonly StoredEntry[]): VerifyResult {
  const verifier = createChainVerifier();
  verifier.feed(entries);
  return verifier.result();
}
