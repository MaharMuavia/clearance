import { IDENTITY_ORDER, attemptOf } from '../jira/port';
import type { Attempt, JiraPort } from '../jira/port';
import { describeShape, resolveCaller } from './context';
import { describeInputError, probeInputSchema } from './inputs';

/**
 * Phase 0 diagnostic. Answers the live VERIFY items in one call:
 *   3  where accountId lives and what the invocation context looks like (shapes only, no values)
 *   4  which identities can read an issue from inside an action
 *   8  whether the Jira notify endpoint is usable (only when sendTestEmail is true)
 *   9  whether the app can check another account's permissions
 * It reads one issue's project id and writes nothing to Jira. Removed once VERIFIED.md is complete.
 */

const PERMISSIONS = ['BROWSE_PROJECTS', 'ADD_COMMENTS', 'EDIT_ISSUES', 'TRANSITION_ISSUES'] as const;

export interface ProbeResult {
  status: 'ok' | 'refused';
  reason?: string;
  callerFound: boolean;
  payloadShape: unknown;
  contextShape: unknown;
  identities: Attempt[];
  permissionCheck: { status: number | null; error?: string; granted?: string[] } | null;
  notify: { status: number | null; error?: string } | 'not-requested' | 'skipped';
}

export async function runProbe(jira: JiraPort, payload: unknown, context: unknown): Promise<ProbeResult> {
  const caller = resolveCaller(context);
  const base: ProbeResult = {
    status: 'ok',
    callerFound: caller !== null,
    payloadShape: describeShape(payload, 3),
    contextShape: describeShape(context, 3),
    identities: [],
    permissionCheck: null,
    notify: 'not-requested',
  };

  const input = probeInputSchema.safeParse(payload);
  if (!input.success) {
    return { ...base, status: 'refused', reason: `Invalid input. ${describeInputError(input.error)}` };
  }
  if (caller === null) {
    return { ...base, status: 'refused', reason: 'No accountId found in the invocation context.' };
  }
  const { issueKey, sendTestEmail } = input.data;

  let issueId: string | null = null;
  for (const identity of IDENTITY_ORDER) {
    const read = await jira.readIssue(identity, caller.accountId, issueKey);
    base.identities.push(attemptOf(identity, 'read', read));
    if (read.ok) issueId = read.data.id;
  }

  if (issueId !== null) {
    const granted = await jira.grantedIssuePermissions(caller.accountId, issueId, PERMISSIONS);
    base.permissionCheck = granted.ok
      ? { status: granted.status, granted: granted.data }
      : { status: granted.status, error: granted.error };
  }

  if (sendTestEmail) {
    if (issueId === null) {
      base.notify = 'skipped';
    } else {
      const sent = await jira.notifyUser(
        issueKey,
        caller.accountId,
        `Clearance diagnostic for ${issueKey}`,
        'This is a test notification sent by the Clearance Phase 0 diagnostic. No action is needed.',
      );
      base.notify = sent.ok ? { status: sent.status } : { status: sent.status, error: sent.error };
    }
  }

  return base;
}

export function probeHandler(jira: JiraPort) {
  return async (payload: unknown, context: unknown): Promise<string> => {
    const result = await runProbe(jira, payload, context);
    console.info(JSON.stringify({ tool: 'phase0-probe', result }));
    return JSON.stringify(result);
  };
}
