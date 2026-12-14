import type { LedgerFilter } from '../db/ledger-repo';
import type { StoredRule } from '../db/policy-repo';
import type { Json } from '../domain/ledger/canonical';
import type { StoredEntry } from '../domain/ledger/chain';
import { outcomeOf } from '../domain/ledger/outcome';
import type { Outcome } from '../domain/ledger/outcome';
import { RESERVED_LABELS, REVERSIBLE, WRITE_TOOLS } from '../domain/tools/catalog';
import type { Actor } from '../jira/gateway';
import type { PipelineDeps } from './deps';
import { loadRole } from './roles';

/**
 * Who may read which ledger entries, and the shape they are read in. Used by the Ledger
 * page, the issue panel and the Auditor's tool, so all three follow one rule:
 *
 * - Jira admins and approvers read everything.
 * - Everyone else reads the entries of projects they can browse. Entries with no project
 *   (settings and rule changes) are not theirs to read.
 *
 * Ledger entries hold names and ids, never issue content.
 */

const SESSION: Actor = { kind: 'session' };

/** The agent label on every call the sample scenario makes. The pages mark these "Sample". */
export const SAMPLE_LABEL = RESERVED_LABELS.sample;

export type Scope = { kind: 'all' } | { kind: 'projects'; keys: string[] };
export type Access = { ok: true; approver: boolean; admin: boolean; scope: Scope } | { ok: false; reason: string };

export async function ledgerAccess(deps: Pick<PipelineDeps, 'jira' | 'settings'>): Promise<Access> {
  const role = await loadRole(deps.jira, await deps.settings.load());
  if (!role.ok) return role;
  if (role.approver) return { ok: true, approver: true, admin: role.facts.isAdmin, scope: { kind: 'all' } };
  const projects = await deps.jira.listProjects(SESSION);
  if (!projects.ok) return { ok: false, reason: `Your projects could not be read (${projects.error}).` };
  return { ok: true, approver: false, admin: false, scope: { kind: 'projects', keys: projects.data.map((project) => project.key) } };
}

/** The filter narrowed to what the reader may see, or null when that is nothing. */
export function scoped(filter: LedgerFilter, scope: Scope): LedgerFilter | null {
  if (scope.kind === 'all') return filter;
  if (filter.project !== undefined) return scope.keys.includes(filter.project) ? filter : null;
  return scope.keys.length === 0 ? null : { ...filter, projects: scope.keys };
}

/**
 * available: the change can be undone from its snapshot. reverted: it already was.
 * none: not an executed change, not reversible, its snapshot has been purged, or the reader
 * may not revert.
 */
export type RevertMark = 'available' | 'reverted' | 'none';

export interface EntryView {
  seq: number;
  ts: number;
  event: string;
  actor: string;
  approver: string | null;
  /** Self-reported by the calling agent. Unverified. */
  agentLabel: string | null;
  tool: string | null;
  project: string | null;
  issue: string | null;
  decision: string | null;
  enforced: boolean;
  ruleId: string | null;
  /** The rule's current name, or null when there was no rule or it has since been deleted. */
  rule: string | null;
  requestId: string | null;
  /** Null for a reader who is not an approver: a hash of a few possible values can be guessed back. */
  payloadHash: string | null;
  refSeq: number | null;
  detail: { [key: string]: Json };
  /** How an execution went; null for every other entry. */
  outcome: Outcome | null;
  prevHash: string;
  hash: string;
  /** Made by the sample scenario. */
  sample: boolean;
  revert: RevertMark;
}

const reversible = (tool: string | null): boolean => WRITE_TOOLS.some((candidate) => candidate === tool && REVERSIBLE[candidate]);

/** @param approver whether the reader may revert; nobody else is told what can be reverted, or given payload hashes. */
export async function entryViews(
  deps: Pick<PipelineDeps, 'snapshots'>,
  entries: readonly StoredEntry[],
  rules: readonly StoredRule[],
  approver: boolean,
): Promise<EntryView[]> {
  const marks = new Map<number, RevertMark>();
  if (approver) {
    const executed = entries.filter((entry) => entry.event === 'execution' && reversible(entry.tool)).map((entry) => entry.seq);
    for (const snapshot of await deps.snapshots.listByLedgerSeqs(executed)) {
      marks.set(snapshot.ledgerSeq, snapshot.revertedSeq === null ? 'available' : 'reverted');
    }
  }
  const names = new Map(rules.map((stored) => [stored.rule.id, stored.rule.name]));
  return entries.map((entry) => ({
    seq: entry.seq,
    ts: entry.ts,
    event: entry.event,
    actor: entry.actor,
    approver: entry.approver,
    agentLabel: entry.agentLabel,
    tool: entry.tool,
    project: entry.target.project,
    issue: entry.target.issue,
    decision: entry.decision,
    enforced: entry.enforced,
    ruleId: entry.ruleId,
    rule: entry.ruleId === null ? null : (names.get(entry.ruleId) ?? null),
    requestId: entry.requestId,
    payloadHash: approver ? entry.payloadHash : null,
    refSeq: entry.refSeq,
    detail: entry.detail,
    outcome: outcomeOf(entry.event, entry.detail),
    prevHash: entry.prevHash,
    hash: entry.hash,
    sample: entry.agentLabel === SAMPLE_LABEL,
    revert: marks.get(entry.seq) ?? 'none',
  }));
}

/** One page, newest first, and whether older entries remain. */
export async function readEntries(
  deps: Pick<PipelineDeps, 'ledger'>,
  access: Extract<Access, { ok: true }>,
  filter: LedgerFilter,
  limit: number,
): Promise<{ entries: StoredEntry[]; more: boolean }> {
  const allowed = scoped(filter, access.scope);
  if (allowed === null) return { entries: [], more: false };
  const rows = await deps.ledger.query(allowed, limit + 1);
  return { entries: rows.slice(0, limit), more: rows.length > limit };
}
