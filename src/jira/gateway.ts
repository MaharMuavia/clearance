import type { AdfDoc } from './adf';

/**
 * Every Jira call Clearance makes, as an interface. All of them run as a user, never as the
 * app, so Jira's own permission checks always apply and Clearance can never do something
 * the user could not do themselves (docs/VERIFIED.md, items 4 and 9).
 */

/**
 * Who a call runs as.
 * - session: the user in the current invocation (`api.asUser()`).
 * - impersonated: a named user who is not present (`api.asUser(accountId)`), used when an
 *   approved request is executed for its requester.
 */
export type Actor = { kind: 'session' } | { kind: 'impersonated'; accountId: string };

export type JiraResult<T> =
  | { ok: true; status: number; data: T }
  /**
   * `status` is null when the call threw before a response arrived. `error` is a short code,
   * never content. `detail` is Jira's own validation message for a rejected write; it is
   * returned to the caller and never logged.
   */
  | { ok: false; status: number | null; error: string; detail?: string };

export interface IssueState {
  id: string;
  key: string;
  projectKey: string;
  /** software, service_desk or business. */
  projectType: string | null;
  issueType: string;
  status: { name: string; category: string };
  summary: string;
  /** Atlassian Document Format, or null when empty. */
  description: unknown;
  labels: string[];
  assignee: string | null;
  priority: string | null;
  dueDate: string | null;
}

export interface CommentBody {
  id: string;
  /** Atlassian Document Format. */
  body: unknown;
}

export interface TransitionOption {
  id: string;
  toStatus: string;
  toCategory: string;
}

export interface NewIssue {
  projectKey: string;
  issueType: string;
  summary: string;
  description: AdfDoc | null;
}

/** What surrounds an issue, for the review board. Read-only, and all of it untrusted. */
export interface IssueContext {
  links: Array<{ key: string; relation: string; status: string; statusCategory: string }>;
  parent: { key: string; type: string; status: string; statusCategory: string } | null;
  sprint: { name: string; state: string } | null;
  /** Up to the 20 most recent changes, newest first, exactly as Jira recorded them. */
  changes: Array<{ at: string; items: Array<{ field: string; from: string | null; to: string | null }> }>;
  watcherCount: number;
}

export interface Notification {
  /** The name of the group to notify. */
  group: string;
  subject: string;
  textBody: string;
}

/** Field values in the shape Jira's edit endpoint takes. */
export interface FieldChanges {
  summary?: string;
  description?: AdfDoc | null;
  priority?: { name: string };
  duedate?: string | null;
  assignee?: { accountId: string } | null;
}

export interface JiraGateway {
  getIssue(actor: Actor, issueKey: string): Promise<JiraResult<IssueState>>;
  /** Newest first. */
  recentComments(actor: Actor, issueKey: string, limit: number): Promise<JiraResult<CommentBody[]>>;
  issuePermissions(actor: Actor, issueKey: string, permissions: readonly string[]): Promise<JiraResult<Record<string, boolean>>>;
  projectPermissions(actor: Actor, projectKey: string, permissions: readonly string[]): Promise<JiraResult<Record<string, boolean>>>;
  /** Names of the issue types that can be created in the project (sub-task types excluded). */
  issueTypes(actor: Actor, projectKey: string): Promise<JiraResult<string[]>>;
  transitions(actor: Actor, issueKey: string): Promise<JiraResult<TransitionOption[]>>;
  /** Links, parent, sprint, recent changes and watcher count of an issue. */
  issueContext(actor: Actor, issueKey: string): Promise<JiraResult<IssueContext>>;
  /** Names of up to 50 groups on the site, for choosing the approvers group. */
  findGroups(actor: Actor): Promise<JiraResult<string[]>>;
  /** Up to 50 projects the actor can see. */
  listProjects(actor: Actor): Promise<JiraResult<Array<{ key: string; name: string }>>>;
  /** Display names for account ids, as the actor is allowed to see them. Unknown ids are left out. */
  userNames(actor: Actor, accountIds: readonly string[]): Promise<JiraResult<Record<string, string>>>;
  /** Whether the actor is a Jira admin (the ADMINISTER global permission). */
  isAdmin(actor: Actor): Promise<JiraResult<boolean>>;
  commentExists(actor: Actor, issueKey: string, commentId: string): Promise<JiraResult<boolean>>;
  /** Names of the groups the actor belongs to. */
  myGroups(actor: Actor): Promise<JiraResult<string[]>>;
  /** The site's own host name, for example team.atlassian.net. */
  siteHost(actor: Actor): Promise<JiraResult<string>>;

  addComment(actor: Actor, issueKey: string, body: AdfDoc, internal: boolean): Promise<JiraResult<{ id: string }>>;
  addLabel(actor: Actor, issueKey: string, label: string): Promise<JiraResult<null>>;
  setFields(actor: Actor, issueKey: string, changes: FieldChanges): Promise<JiraResult<null>>;
  transition(actor: Actor, issueKey: string, transitionId: string): Promise<JiraResult<null>>;
  createIssue(actor: Actor, issue: NewIssue): Promise<JiraResult<{ id: string; key: string }>>;
  removeLabel(actor: Actor, issueKey: string, label: string): Promise<JiraResult<null>>;
  deleteComment(actor: Actor, issueKey: string, commentId: string): Promise<JiraResult<null>>;
  /** Queues one Jira email about the issue to the members of a group. Jira never mails the caller. */
  notify(actor: Actor, issueKey: string, message: Notification): Promise<JiraResult<null>>;
}
