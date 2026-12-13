import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical';
import type { Json } from './canonical';

/**
 * The ledger is an append-only hash chain:
 *
 *   hash = sha256(prevHash + canonicalJSON(record))
 *
 * `record` is every stored field of the entry except the two hashes, so no column can be
 * changed without breaking the chain. The first entry links to GENESIS_HASH.
 */

export const GENESIS_HASH = '0'.repeat(64);

export const LEDGER_EVENTS = [
  'decision',
  'approval',
  'rejection',
  'execution',
  'expiry',
  'target-changed',
  'revert',
  'policy-change',
  'settings-change',
] as const;
export type LedgerEvent = (typeof LEDGER_EVENTS)[number];

export const DECISIONS = ['cleared', 'held', 'refused'] as const;
export type Decision = (typeof DECISIONS)[number];

/** Everything about an entry except its position in the chain. */
export interface LedgerBody {
  /** Epoch milliseconds, UTC. */
  ts: number;
  event: LedgerEvent;
  /** Account id of the user the event is attributed to, or "system" for scheduled jobs. */
  actor: string;
  approver: string | null;
  /** Self-reported by the calling agent. Unverified. */
  agentLabel: string | null;
  tool: string | null;
  target: { project: string | null; issue: string | null };
  decision: Decision | null;
  /** False when the site was in monitor mode and the decision was recorded but not applied. */
  enforced: boolean;
  ruleId: string | null;
  requestId: string | null;
  payloadHash: string | null;
  /** The seq of the entry this one refers to (a revert points at the entry it undoes). */
  refSeq: number | null;
  /** Event-specific facts: signal names, reasons, outcomes. Never issue content. */
  detail: { [key: string]: Json };
}

export interface LedgerRecord extends LedgerBody {
  seq: number;
}

export interface StoredEntry extends LedgerRecord {
  prevHash: string;
  hash: string;
}

export interface ChainHead {
  seq: number;
  hash: string;
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function recordHash(prevHash: string, record: LedgerRecord): string {
  // Rebuilt field by field so extra properties on the argument can never leak into the hash.
  const hashed: LedgerRecord = {
    seq: record.seq,
    ts: record.ts,
    event: record.event,
    actor: record.actor,
    approver: record.approver,
    agentLabel: record.agentLabel,
    tool: record.tool,
    target: { project: record.target.project, issue: record.target.issue },
    decision: record.decision,
    enforced: record.enforced,
    ruleId: record.ruleId,
    requestId: record.requestId,
    payloadHash: record.payloadHash,
    refSeq: record.refSeq,
    detail: record.detail,
  };
  return sha256Hex(prevHash + canonicalJson(hashed));
}

/** Builds the next entry of the chain. `prev` is the current head, or null for an empty ledger. */
export function sealEntry(prev: ChainHead | null, body: LedgerBody): StoredEntry {
  const seq = prev === null ? 1 : prev.seq + 1;
  const prevHash = prev === null ? GENESIS_HASH : prev.hash;
  const record: LedgerRecord = { ...body, seq };
  return { ...record, prevHash, hash: recordHash(prevHash, record) };
}
