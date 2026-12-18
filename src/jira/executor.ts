import { extractAdfText, fromPlainText } from '../domain/detectors/adf-text';
import type { ExtractedText } from '../domain/detectors/adf-text';
import type { Json } from '../domain/ledger/canonical';
import { requiredPermissions } from '../domain/tools/catalog';
import type { CurrentState, RevertPlan } from '../domain/revert/plan';
import type { ToolCall, UpdateField } from '../domain/tools/catalog';
import { textToAdf } from './adf';
import type { AdfDoc } from './adf';
import type { Actor, FieldChanges, IssueState, JiraGateway, JiraResult } from './gateway';

/**
 * The Jira side of a governed write, in two steps that the pipeline calls separately:
 *
 *   prepare  loads the target as the user, proves the user may do this, and captures what
 *            the write would touch. It never writes.
 *   execute  performs the write and captures the result.
 *
 * A hold stops between the two. An approval, possibly days later and with the calling agent
 * long gone, runs prepare again as the requester and then execute.
 */

export type JsonObject = { [key: string]: Json };

export interface TargetText {
  /** Where the text sits on the issue: summary, description, or "comment <id>". */
  source: string;
  text: ExtractedText;
}

export interface Prepared {
  projectKey: string;
  /** Null when the call creates an issue. */
  issueKey: string | null;
  /** The issue type as Jira names it. */
  issueType: string;
  /** For a transition: the status the issue would move to, as Jira names it. */
  targetStatus: string | null;
  targetStatusCategory: string | null;
  /** Text already on the target, for the target detectors. */
  targetTexts: TargetText[];
  /** The fields this write touches, as they are now. */
  before: JsonObject;
  /** software, service_desk or business. */
  projectType: string | null;
  transitionId: string | null;
}

export type PrepareFailure =
  | {
      ok: false;
      kind: 'refused';
      cause: 'not-found' | 'no-permission' | 'not-possible';
      reason: string;
      /**
       * The target as Jira named it, once Jira has shown that the caller can see it. Null when
       * the caller was never shown to see it: such a call is recorded under no project, so that
       * naming a project is not a way to write into that project's ledger.
       */
      seen: Seen | null;
    }
  | { ok: false; kind: 'error'; reason: string };

export interface Seen {
  projectKey: string;
  issueKey: string | null;
}

export type PrepareResult = { ok: true; prepared: Prepared } | PrepareFailure;

export type ExecuteResult =
  | { ok: true; after: JsonObject; result: JsonObject }
  | { ok: false; status: number | null; error: string; reason: string };

/**
 * How many recent comments are read for the target detectors. 100 is Jira's default page size
 * for comments, so the read stays one request. Older comments are not scanned.
 */
export const COMMENT_SCAN_LIMIT = 100;

type Failed = Extract<JiraResult<unknown>, { ok: false }>;

const refused = (cause: 'not-found' | 'no-permission' | 'not-possible', reason: string, seen: Seen | null = null): PrepareFailure => ({
  ok: false,
  kind: 'refused',
  cause,
  reason,
  seen,
});
const errored = (what: string, failure: Failed): PrepareFailure => ({
  ok: false,
  kind: 'error',
  reason: `Jira could not ${what} (${failure.error}). Nothing was changed.`,
});

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The current value of one updatable field, in snapshot form. */
function fieldSnapshot(issue: IssueState, field: UpdateField): JsonObject {
  switch (field) {
    case 'summary':
      return { summary: issue.summary };
    case 'description':
      return { description: (issue.description ?? null) as Json };
    case 'priority':
      return { priority: issue.priority };
    case 'dueDate':
      return { dueDate: issue.dueDate };
    case 'assignee':
      return { assignee: issue.assignee };
  }
}

function fieldChanges(field: UpdateField, value: string): FieldChanges {
  switch (field) {
    case 'summary':
      return { summary: value };
    case 'description':
      return { description: value === '' ? null : textToAdf(value) };
    case 'priority':
      return { priority: { name: value } };
    case 'dueDate':
      return { duedate: value === '' ? null : value };
    case 'assignee':
      return { assignee: value === '' ? null : { accountId: value } };
  }
}

/** What the field should hold after the write, used when the issue cannot be read back. */
function expectedSnapshot(field: UpdateField, value: string): JsonObject {
  switch (field) {
    case 'summary':
      return { summary: value };
    case 'description':
      return { description: value === '' ? null : (textToAdf(value) as unknown as Json) };
    case 'priority':
      return { priority: value };
    case 'dueDate':
      return { dueDate: value === '' ? null : value };
    case 'assignee':
      return { assignee: value === '' ? null : value };
  }
}

async function prepareCreate(
  jira: JiraGateway,
  actor: Actor,
  call: Extract<ToolCall, { tool: 'create-issue' }>,
): Promise<PrepareResult> {
  const { projectKey, issueType } = call.inputs;
  const missing = refused('not-found', `Project ${projectKey} does not exist or you cannot see it.`);

  const permissions = await jira.projectPermissions(actor, projectKey, ['BROWSE_PROJECTS', ...requiredPermissions(call)]);
  if (!permissions.ok) {
    if (permissions.status === 404 || permissions.status === 400) return missing;
    if (permissions.status === 401 || permissions.status === 403) {
      return refused('no-permission', `You do not have access to project ${projectKey}.`);
    }
    return errored(`check your permissions in ${projectKey}`, permissions);
  }
  if (permissions.data.BROWSE_PROJECTS !== true) return missing;
  const seen: Seen = { projectKey, issueKey: null };
  if (permissions.data.CREATE_ISSUES !== true) {
    return refused('no-permission', `You do not have permission to create issues in ${projectKey}.`, seen);
  }

  const types = await jira.issueTypes(actor, projectKey);
  if (!types.ok) {
    if (types.status === 404) return missing;
    return errored(`list the issue types of ${projectKey}`, types);
  }
  const resolved = types.data.find((name) => sameName(name, issueType));
  if (resolved === undefined) {
    return refused(
      'not-possible',
      `Project ${projectKey} has no issue type "${issueType}". Available: ${types.data.join(', ') || 'none'}.`,
      seen,
    );
  }

  return {
    ok: true,
    prepared: {
      projectKey,
      issueKey: null,
      issueType: resolved,
      targetStatus: null,
      targetStatusCategory: null,
      targetTexts: [],
      before: {},
      projectType: null,
      transitionId: null,
    },
  };
}

export async function prepare(jira: JiraGateway, actor: Actor, call: ToolCall): Promise<PrepareResult> {
  if (call.tool === 'create-issue') return prepareCreate(jira, actor, call);

  const { issueKey } = call.inputs;
  const read = await jira.getIssue(actor, issueKey);
  if (!read.ok) {
    if (read.status === 404) return refused('not-found', `Issue ${issueKey} does not exist or you cannot see it.`);
    if (read.status === 401 || read.status === 403) {
      return refused('no-permission', `You do not have access to ${issueKey}.`);
    }
    return errored(`load ${issueKey}`, read);
  }
  const issue = read.data;
  const seen: Seen = { projectKey: issue.projectKey, issueKey: issue.key };
  // Jira answers an old key of a moved issue with the issue as it is now. Writing through
  // the old key would file the change under a project the issue has left.
  if (issue.key !== issueKey) {
    return refused('not-possible', `${issueKey} has been moved and is now ${issue.key}. Use the current key.`, seen);
  }

  const needed = requiredPermissions(call);
  const permissions = await jira.issuePermissions(actor, issueKey, needed);
  if (!permissions.ok) return errored(`check your permissions on ${issueKey}`, permissions);
  const lacking = needed.filter((permission) => permissions.data[permission] !== true);
  if (lacking.length > 0) {
    return refused('no-permission', `You do not have permission to do this on ${issueKey} (missing ${lacking.join(', ')}).`, seen);
  }

  let targetStatus: string | null = null;
  let targetStatusCategory: string | null = null;
  let transitionId: string | null = null;
  let before: JsonObject;

  switch (call.tool) {
    case 'add-comment':
      before = {};
      break;
    case 'add-label':
      before = { labels: [...issue.labels] };
      break;
    case 'update-field':
      before = fieldSnapshot(issue, call.inputs.field);
      break;
    case 'transition-issue': {
      if (sameName(issue.status.name, call.inputs.targetStatus)) {
        return refused('not-possible', `${issueKey} is already in status "${issue.status.name}".`, seen);
      }
      const options = await jira.transitions(actor, issueKey);
      if (!options.ok) return errored(`list the transitions of ${issueKey}`, options);
      const option = options.data.find((item) => sameName(item.toStatus, call.inputs.targetStatus));
      if (option === undefined) {
        const offered = [...new Set(options.data.map((item) => item.toStatus))].join(', ') || 'none';
        return refused(
          'not-possible',
          `${issueKey} cannot move from "${issue.status.name}" to "${call.inputs.targetStatus}". Statuses available from here: ${offered}.`,
          seen,
        );
      }
      targetStatus = option.toStatus;
      targetStatusCategory = option.toCategory;
      transitionId = option.id;
      before = { status: issue.status.name };
      break;
    }
  }

  const comments = await jira.recentComments(actor, issueKey, COMMENT_SCAN_LIMIT);
  if (!comments.ok) return errored(`read the comments on ${issueKey}`, comments);

  const targetTexts: TargetText[] = [{ source: 'summary', text: fromPlainText(issue.summary) }];
  if (issue.description !== null && issue.description !== undefined) {
    targetTexts.push({ source: 'description', text: extractAdfText(issue.description) });
  }
  for (const comment of comments.data) {
    targetTexts.push({ source: `comment ${comment.id}`, text: extractAdfText(comment.body) });
  }

  return {
    ok: true,
    prepared: {
      projectKey: issue.projectKey,
      issueKey: issue.key,
      issueType: issue.issueType,
      targetStatus,
      targetStatusCategory,
      targetTexts,
      before,
      projectType: issue.projectType,
      transitionId,
    },
  };
}

function writeFailure(target: string, failure: Failed): ExecuteResult {
  const detail = failure.detail === undefined ? '' : `: ${failure.detail}`;
  return {
    ok: false,
    status: failure.status,
    error: failure.error,
    reason: `Jira rejected the change to ${target} (${failure.error})${detail}`,
  };
}

export async function execute(jira: JiraGateway, actor: Actor, call: ToolCall, prepared: Prepared): Promise<ExecuteResult> {
  switch (call.tool) {
    case 'add-comment': {
      const { issueKey, body } = call.inputs;
      // In a service project a plain comment is visible to the customer. Agent comments are
      // posted as internal notes there, so nothing reaches a customer without a human choosing it.
      const internal = prepared.projectType === 'service_desk';
      const write = await jira.addComment(actor, issueKey, textToAdf(body), internal);
      if (!write.ok) return writeFailure(issueKey, write);
      return { ok: true, after: { commentId: write.data.id }, result: { issueKey, commentId: write.data.id, internal } };
    }

    case 'add-label': {
      const { issueKey, label } = call.inputs;
      const write = await jira.addLabel(actor, issueKey, label);
      if (!write.ok) return writeFailure(issueKey, write);
      const readBack = await jira.getIssue(actor, issueKey);
      const previous = Array.isArray(prepared.before.labels) ? (prepared.before.labels as string[]) : [];
      const labels = readBack.ok ? readBack.data.labels : previous.includes(label) ? previous : [...previous, label];
      return { ok: true, after: { labels: [...labels] }, result: { issueKey, labels: [...labels] } };
    }

    case 'update-field': {
      const { issueKey, field, value } = call.inputs;
      const write = await jira.setFields(actor, issueKey, fieldChanges(field, value));
      if (!write.ok) return writeFailure(issueKey, write);
      const readBack = await jira.getIssue(actor, issueKey);
      const after = readBack.ok ? fieldSnapshot(readBack.data, field) : expectedSnapshot(field, value);
      return { ok: true, after, result: { issueKey, field } };
    }

    case 'transition-issue': {
      const { issueKey } = call.inputs;
      if (prepared.transitionId === null || prepared.targetStatus === null) {
        return { ok: false, status: null, error: 'NO_TRANSITION', reason: `No transition was resolved for ${issueKey}.` };
      }
      const write = await jira.transition(actor, issueKey, prepared.transitionId);
      if (!write.ok) return writeFailure(issueKey, write);
      return { ok: true, after: { status: prepared.targetStatus }, result: { issueKey, status: prepared.targetStatus } };
    }

    case 'create-issue': {
      const { projectKey, summary, description } = call.inputs;
      const write = await jira.createIssue(actor, {
        projectKey,
        issueType: prepared.issueType,
        summary,
        description: description === '' ? null : textToAdf(description),
      });
      if (!write.ok) return writeFailure(`project ${projectKey}`, write);
      return { ok: true, after: { issueKey: write.data.key, issueId: write.data.id }, result: { issueKey: write.data.key } };
    }
  }
}

// ---------------------------------------------------------------------------------------
// Reverts. The same executor, the other direction: read what the revert would touch, then
// put the stored value back. The pipeline compares the two between these calls.

export type RevertRead =
  | { ok: true; current: CurrentState }
  | { ok: false; kind: 'refused' | 'error'; reason: string };

export async function readForRevert(jira: JiraGateway, actor: Actor, issueKey: string, plan: RevertPlan): Promise<RevertRead> {
  const gone = (status: number | null): boolean => status === 404 || status === 401 || status === 403;
  if (plan.kind === 'delete-comment') {
    const exists = await jira.commentExists(actor, issueKey, plan.commentId);
    if (!exists.ok) {
      return gone(exists.status)
        ? { ok: false, kind: 'refused', reason: `Issue ${issueKey} does not exist or you cannot see it.` }
        : { ok: false, kind: 'error', reason: `Jira could not read ${issueKey} (${exists.error}). Nothing was changed.` };
    }
    return { ok: true, current: { kind: 'comment', exists: exists.data } };
  }
  const read = await jira.getIssue(actor, issueKey);
  if (!read.ok) {
    return gone(read.status)
      ? { ok: false, kind: 'refused', reason: `Issue ${issueKey} does not exist or you cannot see it.` }
      : { ok: false, kind: 'error', reason: `Jira could not load ${issueKey} (${read.error}). Nothing was changed.` };
  }
  if (plan.kind === 'remove-label') return { ok: true, current: { kind: 'labels', labels: read.data.labels } };
  return { ok: true, current: { kind: 'field', value: fieldSnapshot(read.data, plan.field)[plan.field] ?? null } };
}

/** A stored field value, back in the shape Jira's edit endpoint takes. */
function restoreChanges(field: UpdateField, value: Json): FieldChanges | null {
  switch (field) {
    case 'summary':
      return typeof value === 'string' ? { summary: value } : null;
    case 'description':
      if (value === null) return { description: null };
      return typeof value === 'object' && !Array.isArray(value) ? { description: value as unknown as AdfDoc } : null;
    case 'priority':
      return typeof value === 'string' ? { priority: { name: value } } : null;
    case 'dueDate':
      return value === null || typeof value === 'string' ? { duedate: value } : null;
    case 'assignee':
      if (value === null) return { assignee: null };
      return typeof value === 'string' ? { assignee: { accountId: value } } : null;
  }
}

export type RevertWrite = { ok: true } | { ok: false; status: number | null; error: string; reason: string };

export async function applyRevert(jira: JiraGateway, actor: Actor, issueKey: string, plan: RevertPlan): Promise<RevertWrite> {
  let write: JiraResult<null>;
  switch (plan.kind) {
    case 'set-field': {
      const changes = restoreChanges(plan.field, plan.restore);
      if (changes === null) {
        return { ok: false, status: null, error: 'UNREADABLE_SNAPSHOT', reason: 'The stored previous value cannot be written back.' };
      }
      write = await jira.setFields(actor, issueKey, changes);
      break;
    }
    case 'remove-label':
      write = await jira.removeLabel(actor, issueKey, plan.label);
      break;
    case 'delete-comment':
      write = await jira.deleteComment(actor, issueKey, plan.commentId);
      break;
  }
  if (write.ok) return { ok: true };
  const failed = writeFailure(issueKey, write);
  return failed.ok ? { ok: true } : { ok: false, status: failed.status, error: failed.error, reason: failed.reason };
}
