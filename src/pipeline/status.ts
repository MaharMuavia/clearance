import { z } from 'zod';
import type { HoldRequest, RequestStatus } from '../domain/requests/model';
import type { Caller, PipelineDeps } from './deps';

/**
 * The two read tools an agent uses after a hold. A caller sees only their own requests, and
 * never the content of one: the tool, the target, the status and the reasons.
 */

type Deps = Pick<PipelineDeps, 'requests' | 'policies' | 'now'>;

export interface StatusResult {
  status: RequestStatus | 'not-found';
  requestId: string | null;
  decision: 'held' | null;
  /** The rule that held the request. */
  rule: string | null;
  reason: string;
  next: string;
  /** The approver's note, once there is one. */
  note: string | null;
  tool?: string;
  projectKey?: string;
  issueKey?: string | null;
  createdAt?: string;
  expiresAt?: string;
  decidedAt?: string | null;
}

export interface RequestSummary {
  requestId: string;
  status: RequestStatus;
  tool: string;
  projectKey: string;
  issueKey: string | null;
  reason: string;
  createdAt: string;
  expiresAt: string;
}

export interface ListResult {
  status: 'ok' | 'error';
  requests: RequestSummary[];
  next: string;
}

const NEXT: Record<RequestStatus, string> = {
  pending:
    'Still waiting for a human decision. Do not retry the change and do not attempt it another way. Tell the user it is still pending; check again later.',
  approved: 'A human approved it and Clearance is making the change. Check again shortly.',
  executed: 'A human approved it and the change has been made. Tell the user.',
  rejected:
    'A human rejected this change. Do not retry it and do not attempt it another way. Tell the user, including the note if there is one.',
  expired: 'Nobody decided in time, so the request expired and nothing was changed. Ask the user whether to submit it again.',
  failed: 'A human approved it but the change failed, so nothing was changed. Tell the user the reason.',
};

const requestIdSchema = z.object({
  requestId: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().regex(/^[A-Za-z0-9-]{4,64}$/)),
});

const listSchema = z.object({ limit: z.number().int().min(1).optional().catch(undefined) });

const iso = (ms: number): string => new Date(ms).toISOString();

/** A pending request whose time has run out is already expired, whether or not the hourly job has marked it. */
const effectiveStatus = (request: HoldRequest, now: number): RequestStatus =>
  request.status === 'pending' && request.expiresAt <= now ? 'expired' : request.status;

const NOT_FOUND: StatusResult = {
  status: 'not-found',
  requestId: null,
  decision: null,
  rule: null,
  reason: 'No request with that id belongs to you.',
  next: 'Check the request id with the user, or call list-my-requests to see their requests.',
  note: null,
};

export async function getRequestStatus(deps: Deps, payload: unknown, caller: Caller | null): Promise<StatusResult> {
  const input = requestIdSchema.safeParse(payload);
  if (!input.success || caller === null) return NOT_FOUND;
  const request = await deps.requests.get(input.data.requestId);
  // Someone else's request looks exactly like one that does not exist.
  if (request === null || request.requester !== caller.accountId) return NOT_FOUND;

  const status = effectiveStatus(request, deps.now());
  let rule = request.ruleId;
  if (request.ruleId !== null) {
    const stored = await deps.policies.list();
    rule = stored.find((item) => item.rule.id === request.ruleId)?.rule.name ?? request.ruleId;
  }
  return {
    status,
    requestId: request.id,
    decision: 'held',
    rule,
    reason:
      status === 'failed' && request.failureReason !== null ? `${request.reason} It failed: ${request.failureReason}` : request.reason,
    next: NEXT[status],
    note: request.decisionNote,
    tool: request.tool,
    projectKey: request.projectKey,
    issueKey: request.issueKey,
    createdAt: iso(request.createdAt),
    expiresAt: iso(request.expiresAt),
    decidedAt: request.decidedAt === null ? null : iso(request.decidedAt),
  };
}

export const LIST_DEFAULT = 10;
export const LIST_MAX = 20;

export async function listMyRequests(deps: Deps, payload: unknown, caller: Caller | null): Promise<ListResult> {
  if (caller === null) {
    return { status: 'error', requests: [], next: 'The caller could not be identified. Tell the user.' };
  }
  const input = listSchema.safeParse(payload);
  const limit = Math.min(input.success ? (input.data.limit ?? LIST_DEFAULT) : LIST_DEFAULT, LIST_MAX);
  const now = deps.now();
  const requests = await deps.requests.listByRequester(caller.accountId, limit);
  return {
    status: 'ok',
    requests: requests.map((request) => ({
      requestId: request.id,
      status: effectiveStatus(request, now),
      tool: request.tool,
      projectKey: request.projectKey,
      issueKey: request.issueKey,
      reason: request.reason,
      createdAt: iso(request.createdAt),
      expiresAt: iso(request.expiresAt),
    })),
    next: 'Call get-request-status with a request id for the full details of one request.',
  };
}
