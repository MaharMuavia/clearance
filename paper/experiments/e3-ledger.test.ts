import { expect, test } from 'vitest';
import { recordHash, sealEntry } from '../../src/domain/ledger/chain';
import type { LedgerBody, StoredEntry } from '../../src/domain/ledger/chain';
import { compareCheckpoint } from '../../src/domain/ledger/checkpoint';
import { verifyChain } from '../../src/domain/ledger/verify';
import { save } from './lib';

const N = 200;
const CHECKPOINT = 150;

function body(i: number): LedgerBody {
  const execution = i % 2 === 0;
  return {
    ts: 1_765_800_000_000 + i * 60_000,
    event: execution ? 'execution' : 'decision',
    actor: `acc-${i % 7}`,
    approver: i % 5 === 0 ? 'acc-approver' : null,
    agentLabel: i % 3 === 0 ? 'Triage bot' : null,
    tool: i % 4 < 2 ? 'add-comment' : 'update-field',
    target: { project: 'PROJ', issue: `PROJ-${(i % 30) + 1}` },
    decision: execution ? null : 'cleared',
    enforced: true,
    ruleId: 'default-08',
    requestId: i % 5 === 0 ? `req-${i}` : null,
    payloadHash: String(i).padStart(64, 'a'),
    refSeq: execution ? i - 1 : null,
    detail: execution ? { ok: true } : { signals: [] },
  };
}

function build(): StoredEntry[] {
  const chain: StoredEntry[] = [];
  for (let i = 1; i <= N; i += 1) chain.push(sealEntry(chain.at(-1) ?? null, body(i)));
  return chain;
}

/** Recomputes seq, prevHash and hash of every entry from index `from` on, as a capable attacker would. */
function reseal(chain: StoredEntry[], from: number): StoredEntry[] {
  const out = chain.slice(0, from);
  for (const entry of chain.slice(from)) out.push(sealEntry(out.at(-1) ?? null, entry));
  return out;
}

type Edit = (entry: StoredEntry) => StoredEntry;
const EDITS: Record<string, Edit> = {
  seq: (e) => ({ ...e, seq: e.seq + 1000 }),
  ts: (e) => ({ ...e, ts: e.ts + 1 }),
  event: (e) => ({ ...e, event: 'expiry' }),
  actor: (e) => ({ ...e, actor: 'acc-someone-else' }),
  approver: (e) => ({ ...e, approver: 'acc-forged' }),
  agentLabel: (e) => ({ ...e, agentLabel: 'Forged' }),
  tool: (e) => ({ ...e, tool: 'create-issue' }),
  project: (e) => ({ ...e, target: { ...e.target, project: 'OTHER' } }),
  issue: (e) => ({ ...e, target: { ...e.target, issue: 'PROJ-999' } }),
  decision: (e) => ({ ...e, decision: 'refused' }),
  enforced: (e) => ({ ...e, enforced: !e.enforced }),
  ruleId: (e) => ({ ...e, ruleId: 'default-01' }),
  requestId: (e) => ({ ...e, requestId: 'req-forged' }),
  payloadHash: (e) => ({ ...e, payloadHash: 'f'.repeat(64) }),
  refSeq: (e) => ({ ...e, refSeq: 9999 }),
  detail: (e) => ({ ...e, detail: { forged: true } }),
  prevHash: (e) => ({ ...e, prevHash: 'e'.repeat(64) }),
  hash: (e) => ({ ...e, hash: 'd'.repeat(64) }),
  'content and own hash': (e) => {
    const forged = { ...e, actor: 'acc-someone-else' };
    return { ...forged, hash: recordHash(forged.prevHash, forged) };
  },
};

interface Attack { name: string; group: string; at: number; chain: StoredEntry[]; expectAt: number }

function attacks(chain: StoredEntry[]): Attack[] {
  const list: Attack[] = [];
  const add = (name: string, group: string, at: number, next: StoredEntry[], expectAt: number): void => {
    list.push({ name, group, at, chain: next, expectAt });
  };
  for (let k = 1; k <= N; k += 1) {
    const i = k - 1;
    const entry = chain[i] as StoredEntry;
    for (const [field, edit] of Object.entries(EDITS)) {
      const next = [...chain];
      next[i] = edit(entry);
      add(`edit ${field}`, field === 'content and own hash' ? 'edit and recompute own hash' : 'edit one field', k, next, k);
    }
    add('delete', k === N ? 'delete the last entry' : 'delete (not last)', k, chain.filter((_, j) => j !== i), k);
    if (k < N) {
      const next = [...chain];
      next[i] = chain[i + 1] as StoredEntry;
      next[i + 1] = entry;
      add('swap', 'swap with next', k, next, k);
    }
    add('duplicate', 'duplicate', k, [...chain.slice(0, k), entry, ...chain.slice(k)], k);
    const forged = sealEntry(chain[i - 1] ?? null, { ...body(k), actor: 'acc-forged' });
    add('insert', 'insert a forged entry', k, [...chain.slice(0, i), forged, ...chain.slice(i)], k);
    if (k < N) add('cut tail', 'cut the tail', k, chain.slice(0, k), k + 1);
    const edited = [...chain];
    edited[i] = { ...entry, actor: 'acc-someone-else' };
    add('rewrite', 'edit and recompute all later hashes', k, reseal(edited, i), k);
  }
  return list;
}

test('E3 ledger tampering', () => {
  const chain = build();
  expect(verifyChain(chain)).toMatchObject({ ok: true, checked: N });
  const checkpoint = { seq: CHECKPOINT, hash: (chain[CHECKPOINT - 1] as StoredEntry).hash, ts: 0 };

  const rows = new Map<string, { cases: number; chain: number; located: number; withCheckpoint: number; falseMisses: number[] }>();
  for (const attack of attacks(chain)) {
    const row = rows.get(attack.group) ?? { cases: 0, chain: 0, located: 0, withCheckpoint: 0, falseMisses: [] };
    rows.set(attack.group, row);
    row.cases += 1;
    const result = verifyChain(attack.chain);
    const stored = attack.chain.find((entry) => entry.seq === CHECKPOINT)?.hash ?? null;
    const byCheckpoint = compareCheckpoint(checkpoint, stored) !== 'match';
    if (!result.ok) {
      row.chain += 1;
      // Located: the reported entry is the altered one or the one right after the alteration.
      const position = result.checked + 1;
      if (position === attack.at || position === attack.at + 1) row.located += 1;
    }
    if (!result.ok || byCheckpoint) row.withCheckpoint += 1;
    else row.falseMisses.push(attack.at);
  }
  const table = [...rows].map(([group, r]) => ({
    group,
    cases: r.cases,
    detectedByChain: r.chain,
    located: r.located,
    detectedWithCheckpoint: r.withCheckpoint,
    missedPositions: r.falseMisses.length === 0 ? null : { from: Math.min(...r.falseMisses), to: Math.max(...r.falseMisses) },
  }));
  save('e3-ledger', { entries: N, checkpointAt: CHECKPOINT, total: table.reduce((sum, r) => sum + r.cases, 0), table });
});
