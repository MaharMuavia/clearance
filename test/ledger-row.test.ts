import { describe, expect, it } from 'vitest';
import { LEDGER_COLUMNS, decodeLedgerRow, encodeLedgerEntry } from '../src/db/ledger-row';
import { sealEntry } from '../src/domain/ledger/chain';
import type { LedgerBody, StoredEntry } from '../src/domain/ledger/chain';
import { verifyChain } from '../src/domain/ledger/verify';

const body = (overrides: Partial<LedgerBody> = {}): LedgerBody => ({
  ts: 1_797_000_000_123,
  event: 'execution',
  actor: 'user-1',
  approver: 'user-2',
  agentLabel: 'Release bot',
  tool: 'transition-issue',
  target: { project: 'PROJ', issue: 'PROJ-7' },
  decision: 'held',
  enforced: true,
  ruleId: 'rule-9',
  requestId: 'req-1',
  payloadHash: 'c'.repeat(64),
  refSeq: 3,
  detail: { signals: ['target.hidden-text'], outcome: { status: 204, ok: true }, note: 'caf\u{E9} \u{200B} "q"' },
  ...overrides,
});

/** What Forge SQL hands back: BIGINT as a string, TINYINT as a number, TEXT as a string. */
function asDatabaseRow(entry: StoredEntry): Record<string, unknown> {
  const params = encodeLedgerEntry(entry);
  const row: Record<string, unknown> = {};
  LEDGER_COLUMNS.forEach((column, index) => {
    const value = params[index];
    const bigint = column === 'seq' || column === 'ts' || column === 'ref_seq';
    row[column] = bigint && typeof value === 'number' ? String(value) : value;
  });
  return row;
}

describe('ledger row codec', () => {
  it('writes one parameter per column, with no undefined values', () => {
    const params = encodeLedgerEntry(sealEntry(null, body()));
    expect(params).toHaveLength(LEDGER_COLUMNS.length);
    expect(params.every((param) => param !== undefined)).toBe(true);
  });

  it('round-trips an entry through the database representation unchanged', () => {
    const entry = sealEntry(null, body());
    const decoded = decodeLedgerRow(asDatabaseRow(entry));
    expect(decoded).toEqual(entry);
    expect(verifyChain([decoded])).toMatchObject({ ok: true, checked: 1 });
  });

  it('round-trips nulls, false and an empty detail', () => {
    const entry = sealEntry(
      null,
      body({
        approver: null,
        agentLabel: null,
        tool: null,
        target: { project: null, issue: null },
        decision: null,
        enforced: false,
        ruleId: null,
        requestId: null,
        payloadHash: null,
        refSeq: null,
        detail: {},
      }),
    );
    const decoded = decodeLedgerRow(asDatabaseRow(entry));
    expect(decoded).toEqual(entry);
    expect(verifyChain([decoded]).ok).toBe(true);
  });

  it('accepts BIGINT columns as numbers or as strings', () => {
    const entry = sealEntry({ seq: 41, hash: 'd'.repeat(64) }, body());
    const row = asDatabaseRow(entry);
    expect(decodeLedgerRow({ ...row, seq: 42, ts: entry.ts, ref_seq: 3 })).toEqual(entry);
    expect(decodeLedgerRow({ ...row, seq: '42' }).seq).toBe(42);
  });

  it('decodes a tampered row without throwing, so the verifier can name it', () => {
    const entry = sealEntry(null, body());
    const row = asDatabaseRow(entry);
    for (const tampered of [
      { ...row, decision: 'refused' },
      { ...row, event: 'not-an-event' },
      { ...row, enforced: 0 },
      { ...row, detail: '{"signals":[]}' },
      { ...row, detail: 'not json' },
      { ...row, detail: '[1,2]' },
      { ...row, actor: null },
    ]) {
      const result = verifyChain([decodeLedgerRow(tampered)]);
      expect(result).toMatchObject({ ok: false, break: { seq: 1, reason: 'hash-mismatch' } });
    }
  });

  it('refuses a row without a usable seq', () => {
    expect(() => decodeLedgerRow({ seq: 'abc' })).toThrow();
    expect(() => decodeLedgerRow(null)).toThrow();
  });
});
