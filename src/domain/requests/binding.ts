import { canonicalJson } from '../ledger/canonical';
import type { Json } from '../ledger/canonical';
import { sha256Hex } from '../ledger/chain';
import { WRITE_TOOLS, issueKeyOf, parseToolCall, payloadHash } from '../tools/catalog';
import type { ToolCall, WriteTool } from '../tools/catalog';
import type { HoldRequest } from './model';

/**
 * What ties an approval to the thing that was reviewed.
 *
 * Payload binding: the call is rebuilt from the stored inputs and must hash to the value
 * recorded when the hold was created. Target binding: the fields the write touches must
 * still hold what they held when the approver looked. Review binding: the approval names
 * the version of the request its approver was shown, so a page opened before the stored
 * state was refreshed cannot approve the newer state.
 */

export type BoundCall = { ok: true; call: ToolCall } | { ok: false; code: 'PAYLOAD_MISMATCH'; reason: string };

const mismatch = (reason: string): BoundCall => ({ ok: false, code: 'PAYLOAD_MISMATCH', reason });

export function boundCall(request: Pick<HoldRequest, 'tool' | 'inputs' | 'payloadHash' | 'issueKey'>): BoundCall {
  const tool = WRITE_TOOLS.find((candidate): candidate is WriteTool => candidate === request.tool);
  if (tool === undefined) return mismatch('The stored request names a tool that does not exist.');
  const parsed = parseToolCall(tool, request.inputs);
  if (!parsed.ok) return mismatch('The stored inputs are no longer valid.');
  if (payloadHash(parsed.call) !== request.payloadHash) {
    return mismatch('The stored inputs do not match the hash recorded when the hold was created.');
  }
  if (issueKeyOf(parsed.call) !== request.issueKey) return mismatch('The stored inputs name a different issue than the request.');
  return { ok: true, call: parsed.call };
}

type Snapshot = { [key: string]: Json };

/**
 * The fingerprint of what an approver is shown: the change and the state of the fields it
 * touches. The page sends it back with Approve, and the server refuses it unless the stored
 * request still has it.
 */
export function reviewHash(request: Pick<HoldRequest, 'tool' | 'inputs' | 'before'>): string {
  return sha256Hex(canonicalJson({ tool: request.tool, inputs: request.inputs, before: request.before }));
}

export function sameTarget(before: Snapshot, current: Snapshot): boolean {
  return canonicalJson(before) === canonicalJson(current);
}

/** Names of the fields whose value differs between two snapshots, sorted. */
export function changedFields(before: Snapshot, current: Snapshot): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(current)]);
  return [...keys].filter((key) => canonicalJson(before[key] ?? null) !== canonicalJson(current[key] ?? null) || key in before !== key in current).sort();
}
