import { afterAll, expect, test } from 'vitest';
import { LedgerContentionError, appendEntry } from '../../src/domain/ledger/append';
import type { LedgerBody, StoredEntry } from '../../src/domain/ledger/chain';
import { verifyChain } from '../../src/domain/ledger/verify';
import { drain, rng, save, share } from './lib';

const BODY: LedgerBody = {
  ts: 0, event: 'decision', actor: 'a', approver: null, agentLabel: null, tool: 'add-comment', target: { project: 'P', issue: 'P-1' },
  decision: 'cleared', enforced: true, ruleId: null, requestId: null, payloadHash: null, refSeq: null, detail: {},
};
const realTimeout = globalThis.setTimeout;
const realRandom = Math.random;
afterAll(() => {
  globalThis.setTimeout = realTimeout;
  Math.random = realRandom;
});

async function trial(seed: number, writers: number, low: number, high: number) {
  const random = rng(seed);
  let now = 0;
  let order = 0;
  const timers: Array<{ at: number; order: number; run: () => void }> = [];
  // The app's own pause between attempts uses setTimeout and Math.random; both are replaced
  // so that its code runs unmodified on a simulated clock.
  Math.random = random;
  globalThis.setTimeout = ((run: () => void, ms = 0) => {
    timers.push({ at: now + ms, order: (order += 1), run });
    return 0;
  }) as unknown as typeof setTimeout;
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));
  const entries: StoredEntry[] = [];
  /** One database call: it takes effect halfway through its round trip. */
  const call = async <T>(run: () => T): Promise<T> => {
    const half = (low + random() * (high - low)) / 2;
    await sleep(half);
    const result = run();
    await sleep(half);
    return result;
  };
  const store = {
    head: () => call(() => { const last = entries.at(-1); return last === undefined ? null : { seq: last.seq, hash: last.hash }; }),
    insert: (entry: StoredEntry) => call(() => { if (entries.some((item) => item.seq === entry.seq)) return false; entries.push(entry); return true; }),
  };
  const attempts: number[] = [];
  let gaveUp = 0;
  let pending = writers;
  for (let i = 0; i < writers; i += 1) {
    void appendEntry(store, BODY).then(
      (result) => void attempts.push(result.attempts),
      (error: unknown) => { if (!(error instanceof LedgerContentionError)) throw error; gaveUp += 1; },
    ).finally(() => { pending -= 1; });
  }
  while (pending > 0) {
    await drain();
    if (pending === 0) break;
    timers.sort((a, b) => a.at - b.at || a.order - b.order);
    const next = timers.shift();
    if (next === undefined) continue;
    now = next.at;
    next.run();
  }
  const ok = verifyChain(entries);
  return { attempts, gaveUp, intact: ok.ok && entries.length === writers - gaveUp, ms: now };
}

test('E5 append contention', async () => {
  const TRIALS = 1000;
  const table = [];
  for (const [low, high] of [[5, 15], [10, 30], [20, 60]] as const) {
    for (const writers of [2, 4, 8, 12, 16, 24, 32]) {
      let gaveUp = 0, trialsWithFailure = 0, broken = 0, retried = 0;
      const worst: number[] = [];
      for (let t = 0; t < TRIALS; t += 1) {
        const r = await trial(t * 1000 + writers * 7 + low, writers, low, high);
        gaveUp += r.gaveUp;
        if (r.gaveUp > 0) trialsWithFailure += 1;
        if (!r.intact) broken += 1;
        retried += r.attempts.filter((n) => n > 1).length + r.gaveUp;
        worst.push(r.gaveUp > 0 ? 6 : Math.max(...r.attempts));
      }
      table.push({ latencyMs: `${low}-${high}`, writers, gaveUp: share(gaveUp, writers * TRIALS), burstsWithAFailure: share(trialsWithFailure, TRIALS), meanWritersRetrying: Math.round((retried / TRIALS) * 10) / 10, brokenChains: broken });
    }
  }
  globalThis.setTimeout = realTimeout;
  Math.random = realRandom;
  expect(table.every((row) => row.brokenChains === 0)).toBe(true);
  save('e5-contention', { trialsPerCell: TRIALS, table });
});
