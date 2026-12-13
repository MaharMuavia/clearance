import { textToAdf } from '../jira/adf';
import { IDENTITY_ORDER, attemptOf, isIdentityFailure } from '../jira/port';
import type { Attempt, Identity, JiraPort } from '../jira/port';
import { resolveCaller } from './context';
import { addCommentInputSchema, describeInputError } from './inputs';

/**
 * Phase 0 version of the add-comment tool: a real Jira write with real permission handling,
 * but no policy engine yet (that arrives in Phase 2). The response says which identity
 * performed the write so the exit test answers VERIFY 4.
 */

const REQUIRED_PERMISSIONS = ['BROWSE_PROJECTS', 'ADD_COMMENTS'] as const;

export type AddCommentResult =
  | { status: 'executed'; issueKey: string; commentId: string; executedAs: Identity; attempts: Attempt[] }
  | { status: 'refused'; reason: string; attempts: Attempt[] }
  | { status: 'error'; reason: string; attempts: Attempt[] };

export async function runAddComment(jira: JiraPort, payload: unknown, context: unknown): Promise<AddCommentResult> {
  const attempts: Attempt[] = [];

  const input = addCommentInputSchema.safeParse(payload);
  if (!input.success) {
    return { status: 'refused', reason: `Invalid input. ${describeInputError(input.error)}`, attempts };
  }
  const caller = resolveCaller(context);
  if (caller === null) {
    return { status: 'refused', reason: 'The caller could not be identified, so the write was not attempted.', attempts };
  }
  const { issueKey, body } = input.data;
  const { accountId } = caller;

  for (const identity of IDENTITY_ORDER) {
    const read = await jira.readIssue(identity, accountId, issueKey);
    attempts.push(attemptOf(identity, 'read', read));
    if (!read.ok) {
      if (isIdentityFailure(read)) continue;
      if (read.status === 404) {
        return { status: 'refused', reason: `Issue ${issueKey} does not exist or you cannot see it.`, attempts };
      }
      return { status: 'error', reason: `Jira could not load ${issueKey} (${read.error}).`, attempts };
    }

    if (identity === 'app') {
      // The app can see more than the caller. Prove the caller holds the permissions first.
      const granted = await jira.grantedIssuePermissions(accountId, read.data.id, REQUIRED_PERMISSIONS);
      attempts.push(attemptOf(identity, 'permission-check', granted));
      if (!granted.ok) {
        return {
          status: 'error',
          reason: `Your permissions on ${issueKey} could not be checked (${granted.error}), so the write was not attempted.`,
          attempts,
        };
      }
      const missing = REQUIRED_PERMISSIONS.filter((permission) => !granted.data.includes(permission));
      if (missing.length > 0) {
        return { status: 'refused', reason: `You do not have permission to comment on ${issueKey}.`, attempts };
      }
    }

    const write = await jira.createComment(identity, accountId, issueKey, textToAdf(body));
    attempts.push(attemptOf(identity, 'write', write));
    if (write.ok) {
      return { status: 'executed', issueKey: read.data.key, commentId: write.data.id, executedAs: identity, attempts };
    }
    if (identity !== 'app' && isIdentityFailure(write)) continue;
    if (write.status === 403) {
      return { status: 'refused', reason: `You do not have permission to comment on ${issueKey}.`, attempts };
    }
    return { status: 'error', reason: `Jira rejected the comment on ${issueKey} (${write.error}).`, attempts };
  }

  return {
    status: 'error',
    reason: 'No identity available to Clearance could reach Jira. Nothing was written.',
    attempts,
  };
}

/** Builds the rovo:action handler. The handler returns a compact JSON string for the calling agent. */
export function addCommentHandler(jira: JiraPort) {
  return async (payload: unknown, context: unknown): Promise<string> => {
    const result = await runAddComment(jira, payload, context);
    // Outcome and identity attempts only. Never the comment body, issue content or account ids.
    console.info(JSON.stringify({ tool: 'add-comment', status: result.status, attempts: result.attempts }));
    return JSON.stringify(result);
  };
}
