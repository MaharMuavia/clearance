import type { AdfDoc } from './adf';

/**
 * Which identity a Jira call runs as.
 *
 * - user-session: `api.asUser()`, the user in the current invocation.
 * - user-impersonated: `api.asUser(accountId)`, offline user impersonation.
 * - app: `api.asApp()`. Only ever used together with an explicit permission check for the
 *   calling user, so Clearance never does something the caller could not do themselves.
 *
 * Phase 0 tries them in this order and records which one works (VERIFY 4).
 */
export type Identity = 'user-session' | 'user-impersonated' | 'app';

export const IDENTITY_ORDER: readonly Identity[] = ['user-session', 'user-impersonated', 'app'];

export type JiraResult<T> =
  | { ok: true; status: number; data: T }
  /** `status` is null when the call threw before a response arrived. `error` is a short code, never content. */
  | { ok: false; status: number | null; error: string };

export interface IssueRef {
  id: string;
  key: string;
  projectId: string;
}

export interface JiraPort {
  readIssue(identity: Identity, accountId: string, issueKey: string): Promise<JiraResult<IssueRef>>;
  createComment(
    identity: Identity,
    accountId: string,
    issueKey: string,
    body: AdfDoc,
  ): Promise<JiraResult<{ id: string }>>;
  /** Runs as the app. Returns the subset of `permissions` the account holds on the issue. */
  grantedIssuePermissions(
    accountId: string,
    issueId: string,
    permissions: readonly string[],
  ): Promise<JiraResult<string[]>>;
  /** Runs as the app. Emails one user about an issue through Jira's own notification queue. */
  notifyUser(issueKey: string, accountId: string, subject: string, textBody: string): Promise<JiraResult<null>>;
}

/**
 * True when a failure says "this identity cannot be used here" (the call threw, or 401/403),
 * so the next identity should be tried. A 404 is not an identity failure: for a user identity
 * it means the user cannot see the issue, and the request must be refused.
 */
export function isIdentityFailure(result: JiraResult<unknown>): boolean {
  if (result.ok) return false;
  return result.status === null || result.status === 401 || result.status === 403;
}

export interface Attempt {
  identity: Identity;
  step: 'read' | 'permission-check' | 'write';
  status: number | null;
  error?: string;
}

export function attemptOf(identity: Identity, step: Attempt['step'], result: JiraResult<unknown>): Attempt {
  return result.ok
    ? { identity, step, status: result.status }
    : { identity, step, status: result.status, error: result.error };
}
