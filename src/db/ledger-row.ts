import { canonicalJson } from '../domain/ledger/canonical';
import type { Json } from '../domain/ledger/canonical';
import type { Decision, LedgerEvent, StoredEntry } from '../domain/ledger/chain';
import type { SqlParam } from './sql';

/**
 * Mapping between a ledger entry and its database row.
 *
 * Decoding is deliberately lenient about content: a row that someone edited into nonsense
 * must still decode, so that the verifier can report it as a broken link instead of the
 * whole verification failing. Only a row without a usable `seq` is rejected.
 */

export const LEDGER_COLUMNS = [
  'seq',
  'ts',
  'event',
  'actor',
  'approver',
  'agent_label',
  'tool',
  'target_project',
  'target_issue',
  'decision',
  'enforced',
  'rule_id',
  'request_id',
  'payload_hash',
  'ref_seq',
  'detail',
  'prev_hash',
  'hash',
] as const;

export function encodeLedgerEntry(entry: StoredEntry): SqlParam[] {
  return [
    entry.seq,
    entry.ts,
    entry.event,
    entry.actor,
    entry.approver,
    entry.agentLabel,
    entry.tool,
    entry.target.project,
    entry.target.issue,
    entry.decision,
    entry.enforced ? 1 : 0,
    entry.ruleId,
    entry.requestId,
    entry.payloadHash,
    entry.refSeq,
    canonicalJson(entry.detail),
    entry.prevHash,
    entry.hash,
  ];
}

const text = (value: unknown): string | null => {
  if (typeof value === 'string') return value;
  return value === null || value === undefined ? null : String(value);
};

/** Forge SQL returns BIGINT as a string. */
const integer = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d{1,15}$/.test(value)) return Number(value);
  return null;
};

function detail(value: unknown): { [key: string]: Json } {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as { [key: string]: Json };
      }
    } catch {
      // Falls through: stored text that is not a JSON object can only be the result of tampering.
    }
  }
  return { invalid: text(value) };
}

export function decodeLedgerRow(row: unknown): StoredEntry {
  if (typeof row !== 'object' || row === null) throw new TypeError('ledger row is not an object');
  const r = row as Record<string, unknown>;
  const seq = integer(r.seq);
  if (seq === null) throw new TypeError('ledger row has no usable seq');
  return {
    seq,
    ts: integer(r.ts) ?? -1,
    event: (text(r.event) ?? '') as LedgerEvent,
    actor: text(r.actor) ?? '',
    approver: text(r.approver),
    agentLabel: text(r.agent_label),
    tool: text(r.tool),
    target: { project: text(r.target_project), issue: text(r.target_issue) },
    decision: text(r.decision) as Decision | null,
    enforced: r.enforced === 1 || r.enforced === true || r.enforced === '1',
    ruleId: text(r.rule_id),
    requestId: text(r.request_id),
    payloadHash: text(r.payload_hash),
    refSeq: integer(r.ref_seq),
    detail: detail(r.detail),
    prevHash: text(r.prev_hash) ?? '',
    hash: text(r.hash) ?? '',
  };
}
