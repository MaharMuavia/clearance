import { z } from 'zod';
import { mayDecide } from '../domain/requests/authorize';
import type { Caller, PipelineDeps } from '../pipeline/deps';
import { entryViews } from '../pipeline/ledger-view';
import type { EntryView } from '../pipeline/ledger-view';
import { loadRole } from '../pipeline/roles';
import { SESSION, UNIDENTIFIED, approvalDetail, item, namesFor, refuse } from './views';
import type { ApprovalDetail, ApprovalItem, Refusal } from './views';

/**
 * "Agent activity on this issue", for the issue panel.
 *
 * The issue is the one the panel is on, taken from the invocation context that Jira
 * supplies; nothing the page sends can point it at another issue. The person must be able
 * to see that issue in Jira. Anyone who can sees that a change is waiting and the issue's
 * ledger entries, which hold no content. The change itself is shown only to an approver or
 * to the person who asked for it.
 */

const contextSchema = z.object({
  extension: z.object({ issue: z.object({ key: z.string().regex(/^[A-Z][A-Z0-9_]{1,19}-[1-9][0-9]{0,9}$/) }) }),
});

const PENDING_LIMIT = 20;
const ENTRY_LIMIT = 30;

export type IssueActivity =
  | {
      ok: true;
      issueKey: string;
      /** Whether the person looking may approve, reject and revert. */
      approver: boolean;
      /** Held changes waiting for a decision, newest first. `detail` is null for someone who may not see the content. */
      pending: Array<{ item: ApprovalItem; detail: ApprovalDetail | null }>;
      /** This issue's ledger entries, newest first. */
      entries: EntryView[];
      people: Record<string, string>;
    }
  | Refusal;

export async function getIssueActivity(deps: PipelineDeps, _payload: unknown, caller: Caller | null, context: unknown): Promise<IssueActivity> {
  if (caller === null) return UNIDENTIFIED;
  const where = contextSchema.safeParse(context);
  if (!where.success) return refuse('INVALID_INPUT', 'This only works on a Jira issue.');
  const issueKey = where.data.extension.issue.key;

  const issue = await deps.jira.getIssue(SESSION, issueKey);
  if (!issue.ok) return refuse('NOT_FOUND', 'You cannot see this issue.');
  const settings = await deps.settings.load();
  const role = await loadRole(deps.jira, settings);
  if (!role.ok) return refuse('ERROR', role.reason);

  const now = deps.now();
  const [requests, rules, rows] = await Promise.all([
    // The newest requests about the issue in any status; the waiting ones are picked from them.
    deps.requests.listByIssue(issueKey, 50),
    deps.policies.list(),
    deps.ledger.query({ project: issue.data.projectKey, issue: issueKey }, ENTRY_LIMIT),
  ]);
  const waiting = requests.filter((request) => request.status === 'pending' && request.expiresAt > now).slice(0, PENDING_LIMIT);
  const pending = await Promise.all(
    waiting.map(async (request) => {
      const maySee = role.approver || request.requester === caller.accountId;
      const allowed = mayDecide({ ...role.facts, fourEyes: settings.fourEyes, approver: caller.accountId, requester: request.requester });
      return { item: item(request, now), detail: maySee ? await approvalDetail(deps, request, allowed.ok, now, rules) : null };
    }),
  );
  const entries = await entryViews(deps, rows, rules, role.approver);
  return {
    ok: true,
    issueKey,
    approver: role.approver,
    pending,
    entries,
    people: await namesFor(deps, [...waiting.map((request) => request.requester), ...entries.flatMap((entry) => [entry.actor, entry.approver])]),
  };
}
