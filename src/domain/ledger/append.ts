import { sealEntry } from './chain';
import type { ChainHead, LedgerBody, StoredEntry } from './chain';

/**
 * Appending without a transaction: read the head, build the next entry, insert it. `seq` is
 * unique in the store, so when two writers race only one insert succeeds; the other re-reads
 * the head and tries again with the next seq.
 */

export interface LedgerStore {
  head(): Promise<ChainHead | null>;
  /** Inserts the entry. Resolves to false when an entry with this seq already exists. */
  insert(entry: StoredEntry): Promise<boolean>;
}

export interface AppendOptions {
  /** Called before a retry with the number of the attempt that just lost the race. */
  wait?: (failedAttempt: number) => Promise<void>;
}

export const MAX_APPEND_ATTEMPTS = 5;

export class LedgerContentionError extends Error {
  constructor() {
    super(`The ledger was busy: ${MAX_APPEND_ATTEMPTS} attempts to append lost the race for the next seq.`);
    this.name = 'LedgerContentionError';
  }
}

/** A short random pause that grows with each failure, so racing writers stop colliding. */
const jitter = (failedAttempt: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * 40 * failedAttempt) + 5));

export async function appendEntry(
  store: LedgerStore,
  body: LedgerBody,
  options: AppendOptions = {},
): Promise<{ entry: StoredEntry; attempts: number }> {
  const wait = options.wait ?? jitter;
  for (let attempt = 1; attempt <= MAX_APPEND_ATTEMPTS; attempt += 1) {
    const entry = sealEntry(await store.head(), body);
    if (await store.insert(entry)) return { entry, attempts: attempt };
    if (attempt < MAX_APPEND_ATTEMPTS) await wait(attempt);
  }
  throw new LedgerContentionError();
}
