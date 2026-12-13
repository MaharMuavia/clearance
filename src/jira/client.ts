import api, { route } from '@forge/api';
import { z } from 'zod';
import type { Actor, CommentBody, IssueState, JiraGateway, JiraResult, TransitionOption } from './gateway';

/**
 * The Jira REST calls behind JiraGateway. Every call runs as a user (`api.asUser()` for the
 * user in the current invocation, `api.asUser(accountId)` for an absent requester), never
 * as the app. Paths and response shapes were checked against Atlassian's published OpenAPI
 * document on 13 Dec 2026 (docs/VERIFIED.md).
 */

type Route = ReturnType<typeof route>;

interface RequestInit {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
}

const requester = (actor: Actor) => (actor.kind === 'session' ? api.asUser() : api.asUser(actor.accountId));

/** A short, content-free code for a thrown error: its `code` if it has one, else its class name. */
function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code.slice(0, 60);
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string' && name.length > 0) return name.slice(0, 60);
  }
  return 'UNKNOWN_ERROR';
}

const errorBodySchema = z.object({
  errorMessages: z.array(z.string()).optional(),
  errors: z.record(z.string(), z.string()).optional(),
});

/** Jira's own explanation of a rejected request, shortened. Returned to the caller, never logged. */
async function rejectionDetail(response: { text(): Promise<string> }): Promise<string | undefined> {
  try {
    const parsed = errorBodySchema.safeParse(JSON.parse(await response.text()));
    if (!parsed.success) return undefined;
    const parts = [
      ...(parsed.data.errorMessages ?? []),
      ...Object.entries(parsed.data.errors ?? {}).map(([field, message]) => `${field}: ${message}`),
    ];
    const detail = parts.join(' ').trim();
    return detail.length === 0 ? undefined : detail.slice(0, 300);
  } catch {
    return undefined;
  }
}

async function request<T>(actor: Actor, path: Route, init: RequestInit, schema: z.ZodType<T> | null): Promise<JiraResult<T>> {
  try {
    const response = await requester(actor).requestJira(path, {
      method: init.method ?? 'GET',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    if (!response.ok) {
      const detail = response.status === 400 ? await rejectionDetail(response) : undefined;
      return { ok: false, status: response.status, error: `HTTP_${response.status}`, ...(detail === undefined ? {} : { detail }) };
    }
    if (schema === null) return { ok: true, status: response.status, data: null as T };
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) return { ok: false, status: response.status, error: 'UNEXPECTED_RESPONSE_SHAPE' };
    return { ok: true, status: response.status, data: parsed.data };
  } catch (error) {
    return { ok: false, status: null, error: errorCode(error) };
  }
}

const issueSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  fields: z.object({
    summary: z.string().nullish(),
    description: z.unknown(),
    status: z.object({ name: z.string(), statusCategory: z.object({ key: z.string() }) }),
    issuetype: z.object({ name: z.string() }),
    project: z.object({ key: z.string(), projectTypeKey: z.string().nullish() }),
    labels: z.array(z.string()).nullish(),
    assignee: z.object({ accountId: z.string() }).nullish(),
    priority: z.object({ name: z.string() }).nullish(),
    duedate: z.string().nullish(),
  }),
});

const commentsSchema = z.object({ comments: z.array(z.object({ id: z.string(), body: z.unknown() })) });
const permissionsSchema = z.object({ permissions: z.record(z.string(), z.object({ havePermission: z.boolean() })) });
const issueTypeSchema = z.object({ name: z.string(), subtask: z.boolean().optional() });
const issueTypesSchema = z.object({
  issueTypes: z.array(issueTypeSchema).optional(),
  createMetaIssueType: z.array(issueTypeSchema).optional(),
});
const transitionsSchema = z.object({
  transitions: z.array(
    z.object({
      id: z.string(),
      isAvailable: z.boolean().optional(),
      to: z.object({ name: z.string(), statusCategory: z.object({ key: z.string() }) }),
    }),
  ),
});
const myselfSchema = z.object({ groups: z.object({ items: z.array(z.object({ name: z.string() })) }) });
const serverInfoSchema = z.object({ baseUrl: z.string() });
const createdCommentSchema = z.object({ id: z.string().min(1) });
const createdIssueSchema = z.object({ id: z.string().min(1), key: z.string().min(1) });

const ISSUE_FIELDS = 'summary,description,status,issuetype,project,labels,assignee,priority,duedate';

function grants(data: z.infer<typeof permissionsSchema>, permissions: readonly string[]): Record<string, boolean> {
  return Object.fromEntries(permissions.map((permission) => [permission, data.permissions[permission]?.havePermission === true]));
}

export const jiraClient: JiraGateway = {
  async getIssue(actor, issueKey): Promise<JiraResult<IssueState>> {
    const result = await request(actor, route`/rest/api/3/issue/${issueKey}?fields=${ISSUE_FIELDS}`, {}, issueSchema);
    if (!result.ok) return result;
    const { id, key, fields } = result.data;
    return {
      ok: true,
      status: result.status,
      data: {
        id,
        key,
        projectKey: fields.project.key,
        projectType: fields.project.projectTypeKey ?? null,
        issueType: fields.issuetype.name,
        status: { name: fields.status.name, category: fields.status.statusCategory.key },
        summary: fields.summary ?? '',
        description: fields.description ?? null,
        labels: fields.labels ?? [],
        assignee: fields.assignee?.accountId ?? null,
        priority: fields.priority?.name ?? null,
        dueDate: fields.duedate ?? null,
      },
    };
  },

  async recentComments(actor, issueKey, limit): Promise<JiraResult<CommentBody[]>> {
    const result = await request(
      actor,
      route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&maxResults=${String(limit)}`,
      {},
      commentsSchema,
    );
    if (!result.ok) return result;
    return { ok: true, status: result.status, data: result.data.comments.map(({ id, body }) => ({ id, body })) };
  },

  async issuePermissions(actor, issueKey, permissions) {
    const result = await request(
      actor,
      route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${permissions.join(',')}`,
      {},
      permissionsSchema,
    );
    if (!result.ok) return result;
    return { ok: true, status: result.status, data: grants(result.data, permissions) };
  },

  async projectPermissions(actor, projectKey, permissions) {
    const result = await request(
      actor,
      route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=${permissions.join(',')}`,
      {},
      permissionsSchema,
    );
    if (!result.ok) return result;
    return { ok: true, status: result.status, data: grants(result.data, permissions) };
  },

  async issueTypes(actor, projectKey) {
    const result = await request(
      actor,
      route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=200`,
      {},
      issueTypesSchema,
    );
    if (!result.ok) return result;
    const types = result.data.issueTypes ?? result.data.createMetaIssueType ?? [];
    return { ok: true, status: result.status, data: types.filter((type) => type.subtask !== true).map((type) => type.name) };
  },

  async transitions(actor, issueKey): Promise<JiraResult<TransitionOption[]>> {
    const result = await request(actor, route`/rest/api/3/issue/${issueKey}/transitions`, {}, transitionsSchema);
    if (!result.ok) return result;
    return {
      ok: true,
      status: result.status,
      data: result.data.transitions
        .filter((transition) => transition.isAvailable !== false)
        .map((transition) => ({ id: transition.id, toStatus: transition.to.name, toCategory: transition.to.statusCategory.key })),
    };
  },

  async isAdmin(actor) {
    const result = await request(actor, route`/rest/api/3/mypermissions?permissions=ADMINISTER`, {}, permissionsSchema);
    if (!result.ok) return result;
    return { ok: true, status: result.status, data: result.data.permissions.ADMINISTER?.havePermission === true };
  },

  async commentExists(actor, issueKey, commentId) {
    const result = await request<null>(actor, route`/rest/api/3/issue/${issueKey}/comment/${commentId}`, {}, null);
    if (result.ok) return { ok: true, status: result.status, data: true };
    // Jira answers 404 for a comment that is gone and for one the user cannot see.
    if (result.status === 404) return { ok: true, status: 404, data: false };
    return result;
  },

  async myGroups(actor) {
    const result = await request(actor, route`/rest/api/3/myself?expand=groups`, {}, myselfSchema);
    if (!result.ok) return result;
    return { ok: true, status: result.status, data: result.data.groups.items.map((group) => group.name) };
  },

  async siteHost(actor) {
    const result = await request(actor, route`/rest/api/3/serverInfo`, {}, serverInfoSchema);
    if (!result.ok) return result;
    try {
      return { ok: true, status: result.status, data: new URL(result.data.baseUrl).host.toLowerCase() };
    } catch {
      return { ok: false, status: result.status, error: 'UNEXPECTED_RESPONSE_SHAPE' };
    }
  },

  addComment(actor, issueKey, body, internal) {
    return request(
      actor,
      route`/rest/api/3/issue/${issueKey}/comment`,
      {
        method: 'POST',
        // Jira Service Management reads this property to keep a comment out of the customer's view.
        body: internal ? { body, properties: [{ key: 'sd.public.comment', value: { internal: true } }] } : { body },
      },
      createdCommentSchema,
    );
  },

  addLabel(actor, issueKey, label) {
    return request<null>(
      actor,
      route`/rest/api/3/issue/${issueKey}`,
      { method: 'PUT', body: { update: { labels: [{ add: label }] } } },
      null,
    );
  },

  setFields(actor, issueKey, changes) {
    return request<null>(actor, route`/rest/api/3/issue/${issueKey}`, { method: 'PUT', body: { fields: changes } }, null);
  },

  transition(actor, issueKey, transitionId) {
    return request<null>(
      actor,
      route`/rest/api/3/issue/${issueKey}/transitions`,
      { method: 'POST', body: { transition: { id: transitionId } } },
      null,
    );
  },

  removeLabel(actor, issueKey, label) {
    return request<null>(
      actor,
      route`/rest/api/3/issue/${issueKey}`,
      { method: 'PUT', body: { update: { labels: [{ remove: label }] } } },
      null,
    );
  },

  deleteComment(actor, issueKey, commentId) {
    return request<null>(actor, route`/rest/api/3/issue/${issueKey}/comment/${commentId}`, { method: 'DELETE' }, null);
  },

  notify(actor, issueKey, message) {
    return request<null>(
      actor,
      route`/rest/api/3/issue/${issueKey}/notify`,
      { method: 'POST', body: { subject: message.subject, textBody: message.textBody, to: { groups: [{ name: message.group }] } } },
      null,
    );
  },

  createIssue(actor, issue) {
    return request(
      actor,
      route`/rest/api/3/issue`,
      {
        method: 'POST',
        body: {
          fields: {
            project: { key: issue.projectKey },
            issuetype: { name: issue.issueType },
            summary: issue.summary,
            ...(issue.description === null ? {} : { description: issue.description }),
          },
        },
      },
      createdIssueSchema,
    );
  },
};
