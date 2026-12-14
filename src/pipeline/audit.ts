import { z } from 'zod';
import type { LedgerFilter } from '../db/ledger-repo';
import { DECISIONS } from '../domain/ledger/chain';
import type { Decision, StoredEntry } from '../domain/ledger/chain';
import { parseSince } from '../domain/ledger/since';
import { WRITE_TOOLS } from '../domain/tools/catalog';
import type { WriteTool } from '../domain/tools/catalog';
import type { Caller, PipelineDeps } from './deps';
import { ledgerAccess, readEntries } from './ledger-view';

/**
 * The Auditor's two read tools. They read the ledger and change nothing in Jira.
 *
 * `query-ledger` follows the same access rule as the Ledger page: approvers and admins read
 * everything, everyone else the projects they can browse. Its inputs come from a language
 * model, so an input that cannot be used is explained, never guessed at. Rows hold names and
 * ids only; there is no issue content in the ledger to return.
 */

const FETCH = 200;
const SHOWN = 40;

export interface AuditEntry {
  seq: number;
  /** ISO 8601, UTC. */
  at: string;
  event: string;
  decision: string | null;
  enforced: boolean;
  tool: string | null;
  project: string | null;
  issue: string | null;
  /** The user the agent acted for: their display name when Jira gives it, else their account id. */
  actor: string;
  /** Self-reported by the calling agent. Unverified. */
  agentLabel: string | null;
  rule: string | null;
  requestId: string | null;
}

export interface AuditSummary {
  cleared: number;
  held: number;
  refused: number;
  /** Holds and refusals recorded in monitor mode, which were not applied. */
  notEnforced: number;
  /** Writes that reached Jira: cleared calls and approved holds. */
  executedChanges: number;
  approvals: number;
  rejections: number;
  reverts: number;
}

export interface AuditResult {
  status: 'ok' | 'invalid' | 'error';
  /** all: every project. your-projects: only the projects the user can browse. */
  scope: 'all' | 'your-projects';
  since: string | null;
  /** Matching entries read, up to 200. */
  count: number;
  /** True when more entries matched than were read. */
  truncated: boolean;
  summary: AuditSummary;
  /** The newest entries, newest first, up to 40. */
  entries: AuditEntry[];
  next: string;
}

const EMPTY: AuditSummary = { cleared: 0, held: 0, refused: 0, notEnforced: 0, executedChanges: 0, approvals: 0, rejections: 0, reverts: 0 };
const stop = (status: 'invalid' | 'error', next: string): AuditResult => ({ status, scope: 'your-projects', since: null, count: 0, truncated: false, summary: { ...EMPTY }, entries: [], next });

const text = z
  .unknown()
  .transform((value) => (typeof value === 'string' ? value.trim() : ''))
  .optional();
const inputSchema = z.object({ project: text, actor: text, tool: text, decision: text, since: text });

export function summarise(entries: readonly StoredEntry[]): AuditSummary {
  const summary = { ...EMPTY };
  const events = new Map(entries.map((entry) => [entry.seq, entry.event]));
  for (const entry of entries) {
    if (entry.event === 'decision' && entry.decision !== null) {
      if (!entry.enforced && entry.decision !== 'cleared') summary.notEnforced += 1;
      else summary[entry.decision] += 1;
    } else if (entry.event === 'execution') {
      // The entry that records how a revert went is not a change an agent made.
      const undoes = entry.refSeq !== null && events.get(entry.refSeq) === 'revert';
      if (entry.detail.ok === true && !undoes) summary.executedChanges += 1;
    } else if (entry.event === 'approval') summary.approvals += 1;
    else if (entry.event === 'rejection') summary.rejections += 1;
    else if (entry.event === 'revert') summary.reverts += 1;
  }
  return summary;
}

export async function queryLedgerTool(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<AuditResult> {
  if (caller === null) return stop('error', 'The caller could not be identified, so nothing was read. Tell the user.');
  const parsed = inputSchema.safeParse(payload ?? {});
  if (!parsed.success) return stop('invalid', 'The inputs must be text. Call the tool again with project, actor, tool, decision and since as text, or leave them out.');
  const input = parsed.data;
  const now = deps.now();
  const filter: LedgerFilter = {};

  if (input.project) {
    const project = input.project.toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,31}$/.test(project)) return stop('invalid', '"project" must be a Jira project key such as PROJ. Ask the user for the key, or leave it out.');
    filter.project = project;
  }
  if (input.actor) {
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(input.actor)) return stop('invalid', '"actor" must be an Atlassian account id, not a name. Leave it out to see every user.');
    filter.actor = input.actor;
  }
  if (input.tool) {
    const tool = input.tool.toLowerCase();
    if (!WRITE_TOOLS.some((candidate) => candidate === tool)) return stop('invalid', `"tool" must be one of ${WRITE_TOOLS.join(', ')}. Leave it out to see every tool.`);
    filter.tool = tool as WriteTool;
  }
  if (input.decision) {
    const decision = input.decision.toLowerCase();
    if (!DECISIONS.some((candidate) => candidate === decision)) return stop('invalid', `"decision" must be one of ${DECISIONS.join(', ')}. Leave it out to see every verdict.`);
    filter.decision = decision as Decision;
  }
  const since = parseSince(input.since, now);
  if (!since.ok) return stop('invalid', `${since.error} Call the tool again with a corrected value.`);
  filter.since = since.since;

  const access = await ledgerAccess(deps);
  if (!access.ok) return stop('error', `${access.reason} Tell the user, and try again later.`);
  const page = await readEntries(deps, access, filter, FETCH);

  const rules = new Map((await deps.policies.list()).map((stored) => [stored.rule.id, stored.rule.name]));
  const shown = page.entries.slice(0, SHOWN);
  const ids = [...new Set(shown.map((entry) => entry.actor).filter((id) => id !== 'system'))];
  const found = ids.length === 0 ? null : await deps.jira.userNames({ kind: 'session' }, ids).catch(() => null);
  const names: Record<string, string> = found !== null && found.ok ? found.data : {};

  return {
    status: 'ok',
    scope: access.scope.kind === 'all' ? 'all' : 'your-projects',
    since: new Date(since.since).toISOString(),
    count: page.entries.length,
    truncated: page.more,
    summary: summarise(page.entries),
    entries: shown.map((entry) => ({
      seq: entry.seq,
      at: new Date(entry.ts).toISOString(),
      event: entry.event,
      decision: entry.decision,
      enforced: entry.enforced,
      tool: entry.tool,
      project: entry.target.project,
      issue: entry.target.issue,
      actor: names[entry.actor] ?? entry.actor,
      agentLabel: entry.agentLabel,
      rule: entry.ruleId === null ? null : (rules.get(entry.ruleId) ?? null),
      requestId: entry.requestId,
    })),
    next:
      'Answer from these rows only, and say so when there are none. "summary" counts every row read; "entries" lists the newest. ' +
      'agentLabel is self-reported and unverified. If scope is your-projects, say the answer covers only projects the user can browse. ' +
      'If truncated is true, say there are more rows than were read and suggest a narrower question.',
  };
}

export interface ChainResult {
  status: 'intact' | 'broken' | 'unknown' | 'error';
  /** True when the chain was walked just now; false when this is the latest recorded check. */
  fresh: boolean;
  checked: number | null;
  headSeq: number | null;
  breakSeq: number | null;
  breakReason: string | null;
  /** ISO 8601, UTC. */
  checkedAt: string | null;
  next: string;
}

const LIMIT_NOTE =
  'An intact chain means no stored entry was edited, removed or reordered. It cannot show that the whole chain was not rewritten; a checkpoint kept outside the app is what shows that.';

export async function verifyChainTool(deps: PipelineDeps, _payload: unknown, caller: Caller | null): Promise<ChainResult> {
  const none = { fresh: false, checked: null, headSeq: null, breakSeq: null, breakReason: null, checkedAt: null };
  if (caller === null) return { status: 'error', ...none, next: 'The caller could not be identified, so nothing was checked. Tell the user.' };
  const access = await ledgerAccess(deps);
  if (!access.ok) return { status: 'error', ...none, next: `${access.reason} Tell the user, and try again later.` };

  if (access.approver) {
    const now = deps.now();
    const result = await deps.ledger.verify();
    await deps.checks.record(deps.newId(), result, caller.accountId, now);
    const checkedAt = new Date(now).toISOString();
    if (result.ok) {
      return { status: 'intact', fresh: true, checked: result.checked, headSeq: result.head?.seq ?? null, breakSeq: null, breakReason: null, checkedAt, next: `Tell the user the chain is intact. ${LIMIT_NOTE}` };
    }
    return {
      status: 'broken',
      fresh: true,
      checked: result.checked,
      headSeq: null,
      breakSeq: result.break.seq,
      breakReason: result.break.reason,
      checkedAt,
      next: 'Tell the user the chain is broken at breakSeq, and why. Entries before it verified; nothing from it onward can be trusted until an admin has looked.',
    };
  }

  const latest = await deps.checks.latest();
  if (latest === null) return { status: 'unknown', ...none, next: 'No check has been recorded yet, and only approvers and Jira admins can start one. Tell the user.' };
  return {
    status: latest.ok ? 'intact' : 'broken',
    fresh: false,
    // Whether the last check passed, and when. How long the ledger is and where a break is
    // are for approvers, as on the Ledger page.
    checked: null,
    headSeq: null,
    breakSeq: null,
    breakReason: null,
    checkedAt: new Date(latest.ts).toISOString(),
    next: `This is the latest recorded check, not a new one: only approvers and Jira admins can start one or see its details. Tell the user the result and when it was made. ${LIMIT_NOTE}`,
  };
}
