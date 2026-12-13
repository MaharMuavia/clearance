import { z } from 'zod';
import type { StoredBrief } from '../db/brief-repo';
import type { Brief } from '../domain/board/brief';
import type { Json } from '../domain/ledger/canonical';
import { mayDecide } from '../domain/requests/authorize';
import { displayDiff } from '../domain/requests/display-diff';
import type { FieldDiff } from '../domain/requests/display-diff';
import { isOverdue } from '../domain/requests/lifecycle';
import type { HoldRequest, RequestStatus } from '../domain/requests/model';
import { REVERSIBLE, WRITE_TOOLS } from '../domain/tools/catalog';
import type { Caller, PipelineDeps } from '../pipeline/deps';
import { loadRole } from '../pipeline/roles';

/**
 * What the Approvals screen reads. Every function works out the caller's role again, from
 * Jira, before it returns anything: the frontend is never trusted to say who is an approver.
 *
 * Lists carry no content. The payload, the before values and the detector excerpts are
 * returned only for a single request, and only to an approver or the requester.
 */

export type Refusal = { ok: false; code: 'NOT_APPROVER' | 'NOT_ADMIN' | 'NOT_FOUND' | 'INVALID_INPUT' | 'ERROR'; reason: string };
export const refuse = (code: Refusal['code'], reason: string): Refusal => ({ ok: false, code, reason });
const NOT_APPROVER = refuse('NOT_APPROVER', 'Only Jira admins and members of the approvers group can see this.');
export const UNIDENTIFIED = refuse('NOT_APPROVER', 'You could not be identified.');

const effectiveStatus = (request: HoldRequest, now: number): RequestStatus => (isOverdue(request, now) ? 'expired' : request.status);
const reversible = (tool: string): boolean => WRITE_TOOLS.some((candidate) => candidate === tool && REVERSIBLE[candidate]);

export type WhoAmI =
  | { ok: true; accountId: string; isAdmin: boolean; isApprover: boolean; mode: string; fourEyes: boolean; approversGroup: string | null }
  | Refusal;

export async function whoAmI(deps: PipelineDeps, caller: Caller | null): Promise<WhoAmI> {
  if (caller === null) return UNIDENTIFIED;
  const settings = await deps.settings.load();
  const role = await loadRole(deps.jira, settings);
  if (!role.ok) return refuse('ERROR', role.reason);
  return {
    ok: true,
    accountId: caller.accountId,
    isAdmin: role.facts.isAdmin,
    isApprover: role.approver,
    mode: settings.mode,
    fourEyes: settings.fourEyes,
    approversGroup: settings.approversGroup,
  };
}

export interface ApprovalItem {
  id: string;
  status: RequestStatus;
  tool: string;
  projectKey: string;
  issueKey: string | null;
  requester: string;
  agentLabel: string | null;
  reason: string;
  /** Names of the signals the detectors raised. */
  signals: string[];
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
}

/**
 * Display names for the account ids on a screen, read as the person looking. Best effort:
 * when Jira will not say, the screen shows the ids.
 */
export async function namesFor(deps: Pick<PipelineDeps, 'jira'>, accountIds: ReadonlyArray<string | null>): Promise<Record<string, string>> {
  const ids = [...new Set(accountIds.filter((id): id is string => id !== null && id !== 'system'))];
  if (ids.length === 0) return {};
  const names = await deps.jira.userNames({ kind: 'session' }, ids).catch(() => null);
  return names !== null && names.ok ? names.data : {};
}

export function item(request: HoldRequest, now: number): ApprovalItem {
  return {
    id: request.id,
    status: effectiveStatus(request, now),
    tool: request.tool,
    projectKey: request.projectKey,
    issueKey: request.issueKey,
    requester: request.requester,
    agentLabel: request.agentLabel,
    reason: request.reason,
    signals: [...new Set(request.hits.map((hit) => hit.signal))].sort(),
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
    decidedAt: request.decidedAt,
    decidedBy: request.decidedBy,
  };
}

const FILTERS = {
  pending: ['pending'],
  decided: ['approved', 'executed', 'failed', 'rejected'],
  expired: ['pending', 'expired'],
} as const satisfies Record<string, readonly RequestStatus[]>;
const listSchema = z.object({ filter: z.enum(['pending', 'decided', 'expired']) });
const LIST_LIMIT = 50;

export type ApprovalList = { ok: true; items: ApprovalItem[]; people: Record<string, string> } | Refusal;

export async function listApprovals(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<ApprovalList> {
  if (caller === null) return UNIDENTIFIED;
  const parsed = listSchema.safeParse(payload);
  if (!parsed.success) return refuse('INVALID_INPUT', 'Unknown filter.');
  const role = await loadRole(deps.jira, await deps.settings.load());
  if (!role.ok) return refuse('ERROR', role.reason);
  if (!role.approver) return NOT_APPROVER;

  const { filter } = parsed.data;
  const now = deps.now();
  const items = (await deps.requests.listByStatus(FILTERS[filter], LIST_LIMIT)).map((request) => item(request, now));
  // A pending request past its time is expired, whether or not the hourly job has marked it.
  const wanted = filter === 'pending' ? items.filter((i) => i.status === 'pending') : filter === 'expired' ? items.filter((i) => i.status === 'expired') : items;
  return { ok: true, items: wanted, people: await namesFor(deps, wanted.flatMap((i) => [i.requester, i.decidedBy])) };
}

export interface ApprovalDetail extends ApprovalItem {
  /** The exact inputs that will be executed. */
  inputs: { [key: string]: Json };
  /** The fields the write touches, as they were when the approver last looked. */
  before: { [key: string]: Json };
  /** The same change as text an approver can read: what each field holds now and would hold. */
  diff: FieldDiff[];
  hits: Array<{ signal: string; technique: string; source: string | null; excerpt: string }>;
  rule: string | null;
  decisionNote: string | null;
  failureReason: string | null;
  reversible: boolean;
  /** Whether the caller could approve this right now. */
  canDecide: boolean;
  /** The review board's advice, or where it stands. Advisory: nothing acts on it. */
  board: BoardView;
}

/**
 * off: the board was not asked about this change. queued, running: a brief is on its way.
 * ready: a brief is stored (it may itself say that seats were unavailable).
 * unavailable: a review was queued and never arrived.
 */
export type BoardView = { state: 'off' | 'queued' | 'running' | 'unavailable' } | { state: 'ready'; brief: Brief };

/** A review that has not arrived after this long is not coming: the consumer's limit is 5 minutes. */
const BOARD_PATIENCE_MS = 15 * 60_000;

export function boardView(stored: StoredBrief | null, now: number): BoardView {
  if (stored === null) return { state: 'off' };
  if (stored.brief !== null) return { state: 'ready', brief: stored.brief };
  if (stored.status !== 'queued' && stored.status !== 'running') return { state: 'unavailable' };
  return now - stored.updatedAt > BOARD_PATIENCE_MS ? { state: 'unavailable' } : { state: stored.status };
}

const detailSchema = z.object({ requestId: z.string().trim().min(1).max(64) });
export type ApprovalView = { ok: true; request: ApprovalDetail; people: Record<string, string> } | Refusal;

export async function getApproval(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<ApprovalView> {
  const missing = refuse('NOT_FOUND', 'There is no request with that id.');
  if (caller === null) return UNIDENTIFIED;
  const parsed = detailSchema.safeParse(payload);
  if (!parsed.success) return refuse('INVALID_INPUT', 'A request id is required.');
  const settings = await deps.settings.load();
  const role = await loadRole(deps.jira, settings);
  if (!role.ok) return refuse('ERROR', role.reason);

  const request = await deps.requests.get(parsed.data.requestId);
  // Someone who may not see it gets the same answer as for an id that does not exist.
  if (request === null || (!role.approver && request.requester !== caller.accountId)) return missing;

  const now = deps.now();
  const status = effectiveStatus(request, now);
  const rule = request.ruleId === null ? null : ((await deps.policies.list()).find((stored) => stored.rule.id === request.ruleId)?.rule.name ?? request.ruleId);
  const allowed = mayDecide({ ...role.facts, fourEyes: settings.fourEyes, approver: caller.accountId, requester: request.requester });
  return {
    ok: true,
    request: {
      ...item(request, now),
      inputs: request.inputs,
      before: request.before,
      diff: displayDiff(request.tool, request.inputs, request.before),
      hits: request.hits.map((hit) => ({ signal: hit.signal, technique: hit.technique, source: hit.source ?? null, excerpt: hit.excerpt })),
      rule,
      decisionNote: request.decisionNote,
      failureReason: request.failureReason,
      reversible: reversible(request.tool),
      canDecide: status === 'pending' && allowed.ok,
      board: boardView(await deps.briefs.get(request.id).catch(() => null), now),
    },
    people: await namesFor(deps, [request.requester, request.decidedBy]),
  };
}

export interface ChangeItem {
  /** The seq of the ledger entry that recorded the execution. */
  seq: number;
  tool: string;
  issueKey: string;
  createdAt: number;
  requestId: string | null;
  reversible: boolean;
  reverted: boolean;
}

export type ChangeList = { ok: true; items: ChangeItem[] } | Refusal;

export async function listChanges(deps: PipelineDeps, caller: Caller | null): Promise<ChangeList> {
  if (caller === null) return UNIDENTIFIED;
  const role = await loadRole(deps.jira, await deps.settings.load());
  if (!role.ok) return refuse('ERROR', role.reason);
  if (!role.approver) return NOT_APPROVER;
  const snapshots = await deps.snapshots.listRecent(LIST_LIMIT);
  return {
    ok: true,
    items: snapshots.map((snapshot) => ({
      seq: snapshot.ledgerSeq,
      tool: snapshot.tool,
      issueKey: snapshot.issueKey,
      createdAt: snapshot.createdAt,
      requestId: snapshot.requestId,
      reversible: reversible(snapshot.tool),
      reverted: snapshot.revertedSeq !== null,
    })),
  };
}
