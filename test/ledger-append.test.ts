import { describe, expect, it } from 'vitest';
import { appendEntry, LedgerContentionError, MAX_APPEND_ATTEMPTS } from '../src/domain/ledger/append';
import type { LedgerStore } from '../src/domain/ledger/append';
import { GENESIS_HASH } from '../src/domain/ledger/chain';
import type { LedgerBody, StoredEntry } from '../src/domain/ledger/chain';
import { verifyChain } from '../src/domain/ledger/verify';

const body = (actor = 'user-1'): LedgerBody => ({
  ts: 1_797_000_000_000,
  event: 'decision',
  actor,
  approver: null,
  agentLabel: null,
  tool: 'add-comment',
  target: { project: 'PROJ', issue: 'PROJ-1' },
  decision: 'cleared',
  enforced: true,
  ruleId: null,
  requestId: null,
  payloadHash: null,
  refSeq: null,
  detail: {},
});

/** An in-memory store that behaves like a table with a unique seq, with real async gaps. */
function memoryStore(): LedgerStore & { rows: StoredEntry[]; inserts: number } {
  const rows: StoredEntry[] = [];
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const store = {
    rows,
    inserts: 0,
    async head() {
      await tick();
      const last = rows.at(-1);
      return last === undefined ? null : { seq: last.seq, hash: last.hash };
    },
    async insert(entry: StoredEntry) {
      await tick();
      store.inserts += 1;
      if (rows.some((row) => row.seq === entry.seq)) return false;
      rows.push(entry);
      return true;
    },
  };
  return store;
}

const noWait = async () => {};

describe('appendEntry', () => {
  it('writes the first entry at seq 1, linked to the genesis hash', async () => {
    const store = memoryStore();
    const { entry, attempts } = await appendEntry(store, body(), { wait: noWait });
    expect(entry).toMatchObject({ seq: 1, prevHash: GENESIS_HASH });
    expect(attempts).toBe(1);
    expect(store.rows).toEqual([entry]);
  });

  it('links each new entry to the current head', async () => {
    const store = memoryStore();
    const first = await appendEntry(store, body(), { wait: noWait });
    const second = await appendEntry(store, body('user-2'), { wait: noWait });
    expect(second.entry).toMatchObject({ seq: 2, prevHash: first.entry.hash });
    expect(verifyChain(store.rows)).toMatchObject({ ok: true, checked: 2 });
  });

  it('re-reads the head and retries when another writer took the seq', async () => {
    const store = memoryStore();
    const results = await Promise.all([
      appendEntry(store, body('a'), { wait: noWait }),
      appendEntry(store, body('b'), { wait: noWait }),
      appendEntry(store, body('c'), { wait: noWait }),
      appendEntry(store, body('d'), { wait: noWait }),
      appendEntry(store, body('e'), { wait: noWait }),
    ]);
    expect(store.rows.map((row) => row.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(verifyChain(store.rows)).toMatchObject({ ok: true, checked: 5 });
    expect(results.map((result) => result.attempts).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(store.rows.map((row) => row.actor))).toEqual(new Set(['a', 'b', 'c', 'd', 'e']));
  });

  it('waits before each retry, passing the number of the attempt that just failed', async () => {
    const store = memoryStore();
    const waits: number[] = [];
    const wait = async (attempt: number) => {
      waits.push(attempt);
    };
    await Promise.all([appendEntry(store, body('a'), { wait }), appendEntry(store, body('b'), { wait })]);
    expect(waits).toEqual([1]);
  });

  it('gives up after the maximum number of attempts and never writes', async () => {
    const store = memoryStore();
    store.insert = async () => {
      store.inserts += 1;
      return false;
    };
    await expect(appendEntry(store, body(), { wait: noWait })).rejects.toBeInstanceOf(LedgerContentionError);
    expect(store.inserts).toBe(MAX_APPEND_ATTEMPTS);
    expect(MAX_APPEND_ATTEMPTS).toBe(5);
    expect(store.rows).toEqual([]);
  });

  it('lets a store failure surface unchanged', async () => {
    const store = memoryStore();
    store.insert = async () => {
      throw new Error('database unavailable');
    };
    await expect(appendEntry(store, body(), { wait: noWait })).rejects.toThrow('database unavailable');
  });
});
