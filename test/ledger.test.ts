import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/domain/ledger/canonical';
import { GENESIS_HASH, recordHash, sealEntry, sha256Hex } from '../src/domain/ledger/chain';
import type { LedgerBody, StoredEntry } from '../src/domain/ledger/chain';
import { compareCheckpoint, parseCheckpoint } from '../src/domain/ledger/checkpoint';
import { createChainVerifier, verifyChain } from '../src/domain/ledger/verify';

const body = (overrides: Partial<LedgerBody> = {}): LedgerBody => ({
  ts: 1_797_000_000_000,
  event: 'decision',
  actor: 'user-1',
  approver: null,
  agentLabel: null,
  tool: 'add-comment',
  target: { project: 'PROJ', issue: 'PROJ-1' },
  decision: 'cleared',
  enforced: true,
  ruleId: 'rule-1',
  requestId: null,
  payloadHash: 'a'.repeat(64),
  refSeq: null,
  detail: { signals: [] },
  ...overrides,
});

function buildChain(length: number): StoredEntry[] {
  const chain: StoredEntry[] = [];
  for (let i = 0; i < length; i += 1) {
    const prev = chain.at(-1) ?? null;
    chain.push(sealEntry(prev, body({ ts: 1_797_000_000_000 + i, actor: `user-${i % 3}` })));
  }
  return chain;
}

describe('canonicalJson', () => {
  it('sorts object keys at every depth', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('is stable regardless of insertion order', () => {
    const one = { tool: 'x', inputs: { issueKey: 'A-1', body: 'hi' } };
    const two = { inputs: { body: 'hi', issueKey: 'A-1' }, tool: 'x' };
    expect(canonicalJson(one)).toBe(canonicalJson(two));
  });

  it('keeps array order', () => {
    expect(canonicalJson([3, 1, 2])).toBe('[3,1,2]');
  });

  it('escapes strings the way JSON does, including unicode and control characters', () => {
    expect(canonicalJson({ s: 'a"b\\c\n\u{200B}\u{E9}' })).toBe('{"s":"a\\"b\\\\c\\n\u{200B}\u{E9}"}');
  });

  it('omits undefined properties and normalises negative zero', () => {
    expect(canonicalJson({ a: undefined, b: -0 })).toBe('{"b":0}');
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['undefined', undefined],
    ['a bigint', 10n],
    ['a function', () => 1],
    ['a Date', new Date(0)],
    ['a Map', new Map()],
    ['undefined inside an array', [1, undefined]],
  ])('rejects %s', (_name, value) => {
    expect(() => canonicalJson(value)).toThrow(TypeError);
  });
});

describe('hash chain', () => {
  it('hashes sha256(prevHash + canonicalJSON(record))', () => {
    const record = { seq: 1, ...body() };
    expect(recordHash(GENESIS_HASH, record)).toBe(sha256Hex(GENESIS_HASH + canonicalJson(record)));
    expect(recordHash(GENESIS_HASH, record)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('starts at seq 1 from the genesis hash and links each entry to the previous one', () => {
    const chain = buildChain(3);
    expect(chain.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(chain[0]?.prevHash).toBe(GENESIS_HASH);
    expect(chain[1]?.prevHash).toBe(chain[0]?.hash);
    expect(chain[2]?.prevHash).toBe(chain[1]?.hash);
  });

  it('changes the hash when any hashed field changes', () => {
    const base = sealEntry(null, body());
    const variants: Partial<LedgerBody>[] = [
      { ts: 1 },
      { event: 'execution' },
      { actor: 'someone-else' },
      { approver: 'user-9' },
      { agentLabel: 'bot' },
      { tool: 'update-field' },
      { target: { project: 'PROJ', issue: 'PROJ-2' } },
      { decision: 'held' },
      { enforced: false },
      { ruleId: null },
      { requestId: 'req-1' },
      { payloadHash: 'b'.repeat(64) },
      { refSeq: 7 },
      { detail: { signals: ['payload.secret'] } },
    ];
    for (const variant of variants) {
      expect(sealEntry(null, body(variant)).hash, JSON.stringify(variant)).not.toBe(base.hash);
    }
  });
});

describe('verifyChain', () => {
  it('accepts an empty chain', () => {
    expect(verifyChain([])).toEqual({ ok: true, checked: 0, head: null });
  });

  it('accepts a valid chain and reports its head', () => {
    const chain = buildChain(200);
    const last = chain.at(-1);
    expect(verifyChain(chain)).toEqual({ ok: true, checked: 200, head: { seq: 200, hash: last?.hash } });
  });

  it('gives the same answer when fed in pages', () => {
    const chain = buildChain(25);
    const verifier = createChainVerifier();
    for (let i = 0; i < chain.length; i += 7) {
      expect(verifier.feed(chain.slice(i, i + 7))).toBeNull();
    }
    expect(verifier.result()).toEqual(verifyChain(chain));
  });

  it('names the entry whose content was altered', () => {
    const chain = buildChain(50);
    const target = chain[19];
    if (target === undefined) throw new Error('fixture');
    chain[19] = { ...target, decision: 'refused' };
    const result = verifyChain(chain);
    expect(result).toMatchObject({ ok: false, checked: 19, break: { seq: 20, reason: 'hash-mismatch' } });
  });

  it('detects an entry whose hash was recomputed after tampering, at the next link', () => {
    const chain = buildChain(10);
    const target = chain[4];
    if (target === undefined) throw new Error('fixture');
    const forged = { ...target, actor: 'intruder' };
    chain[4] = { ...forged, hash: recordHash(forged.prevHash, forged) };
    expect(verifyChain(chain)).toMatchObject({ ok: false, break: { seq: 6, reason: 'prev-hash-mismatch' } });
  });

  it('detects a deleted entry as a gap', () => {
    const chain = buildChain(10);
    chain.splice(3, 1);
    expect(verifyChain(chain)).toMatchObject({ ok: false, checked: 3, break: { seq: 5, reason: 'seq-gap' } });
  });

  it('detects a chain that does not start at seq 1', () => {
    expect(verifyChain(buildChain(5).slice(1))).toMatchObject({ ok: false, break: { seq: 2, reason: 'seq-gap' } });
  });

  it('detects a first entry that is not linked to the genesis hash', () => {
    const first = sealEntry(null, body());
    const forged = { ...first, prevHash: 'f'.repeat(64) };
    expect(verifyChain([forged])).toMatchObject({ ok: false, break: { seq: 1, reason: 'prev-hash-mismatch' } });
  });

  it('stops at the first break and ignores later pages', () => {
    const chain = buildChain(10);
    const target = chain[2];
    if (target === undefined) throw new Error('fixture');
    chain[2] = { ...target, tool: 'create-issue' };
    const verifier = createChainVerifier();
    expect(verifier.feed(chain.slice(0, 5))).toMatchObject({ seq: 3 });
    expect(verifier.feed(chain.slice(5))).toMatchObject({ seq: 3 });
    expect(verifier.result()).toMatchObject({ ok: false, checked: 2 });
  });
});

describe('checkpoints', () => {
  const chain = buildChain(5);
  const at3 = chain[2];
  if (at3 === undefined) throw new Error('fixture');
  const checkpoint = { seq: 3, hash: at3.hash, ts: 1_797_000_000_999 };

  it('matches when the stored entry at that seq has the checkpoint hash', () => {
    expect(compareCheckpoint(checkpoint, at3.hash)).toBe('match');
  });

  it('reports a mismatch when the chain was rewritten', () => {
    expect(compareCheckpoint(checkpoint, 'e'.repeat(64))).toBe('mismatch');
  });

  it('reports missing when the chain is shorter than the checkpoint', () => {
    expect(compareCheckpoint(checkpoint, null)).toBe('missing');
  });

  it('parses a valid checkpoint and rejects malformed ones', () => {
    expect(parseCheckpoint(checkpoint)).toEqual(checkpoint);
    expect(parseCheckpoint({ seq: 0, hash: at3.hash, ts: 1 })).toBeNull();
    expect(parseCheckpoint({ seq: 3, hash: 'nope', ts: 1 })).toBeNull();
    expect(parseCheckpoint('x')).toBeNull();
  });
});
