import api, { route } from '@forge/api';
import { z } from 'zod';
import type { Actor, CommentBody, IssueContext, IssueState, JiraGateway, JiraResult, TransitionOption } from './gateway';
import { collectPages } from './pages';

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

const linkedIssueSchema = z.object({
  key: z.string(),
  fields: z
    .object({
      status: z.object({ name: z.string(), statusCategory: z.object({ key: z.string() }) }).nullish(),
      issuetype: z.object({ name: z.string() }).nullish(),
    })
    .nullish(),
});
const fieldListSchema = z.array(z.object({ id: z.string(), schema: z.object({ custom: z.string().nullish() }).nullish() }));
const sprintSchema = z.array(z.object({ name: z.string(), state: z.string() }));
const contextSchema = z.object({
  fields: z.record(z.string(), z.unknown()),
  changelog: z
    .object({
      histories: z.array(
        z.object({
          created: z.string(),
          items: z.array(z.object({ field: z.string(), fromString: z.string().nullish(), toString: z.string().nullish() })),
        }),
      ),
    })
    .nullish(),
});
const contextFieldsSchema = z.object({
  issuelinks: z
    .array(
      z.object({
        type: z.object({ inward: z.string().nullish(), outward: z.string().nullish() }),
        inwardIssue: linkedIssueSchema.nullish(),
        outwardIssue: linkedIssueSchema.nullish(),
      }),
    )
    .nullish(),
  parent: linkedIssueSchema.nullish(),
  watches: z.object({ watchCount: z.number() }).nullish(),
});

const groupPickerSchema = z.object({ groups: z.array(z.object({ name: z.string() })) });
const projectSearchSchema = z.object({ values: z.array(z.object({ key: z.string(), name: z.string() })), isLast: z.boolean().optional() });
/** Projects are read 100 at a time, up to 1,000. */
const PROJECT_PAGE = 100;
const PROJECT_PAGES = 10;
const userBulkSchema = z.object({ values: z.array(z.object({ accountId: z.string(), displayName: z.string().nullish() })) });
/** Atlassian account ids: letters, digits, colon and hyphen. Anything else is not sent to Jira. */
const ACCOUNT_ID = /^[A-Za-z0-9:-]{1,128}$/;

/** How Jira Software marks the Sprint custom field, whatever id it has on this site. */
const SPRINT_FIELD = 'com.pyxis.greenhopper.jira:gh-sprint';
const CHANGE_LIMIT = 20;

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

  async issueContext(actor, issueKey): Promise<JiraResult<IssueContext>> {
    // The Sprint field has a different id on every site. Without Jira Software there is none.
    const fieldList = await request(actor, route`/rest/api/3/field`, {}, fieldListSchema);
    if (!fieldList.ok) return fieldList;
    const sprintField = fieldList.data.find((field) => field.schema?.custom === SPRINT_FIELD)?.id ?? null;
    const wanted = ['issuelinks', 'parent', 'watches', ...(sprintField === null ? [] : [sprintField])].join(',');

    const result = await request(actor, route`/rest/api/3/issue/${issueKey}?fields=${wanted}&expand=changelog`, {}, contextSchema);
    if (!result.ok) return result;
    const fields = contextFieldsSchema.safeParse(result.data.fields);
    if (!fields.success) return { ok: false, status: result.status, error: 'UNEXPECTED_RESPONSE_SHAPE' };

    const links: IssueContext['links'] = [];
    for (const link of fields.data.issuelinks ?? []) {
      const other = link.outwardIssue ?? link.inwardIssue;
      if (other === null || other === undefined) continue;
      const relation = (link.outwardIssue ? link.type.outward : link.type.inward) ?? 'relates to';
      links.push({
        key: other.key,
        relation,
        status: other.fields?.status?.name ?? 'unknown',
        statusCategory: other.fields?.status?.statusCategory.key ?? 'unknown',
      });
    }
    const parent = fields.data.parent ?? null;
    const sprints = sprintField === null ? null : sprintSchema.safeParse(result.data.fields[sprintField]);
    const sprintList = sprints !== null && sprints.success ? sprints.data : [];
    const sprint = sprintList.find((item) => item.state === 'active') ?? sprintList.at(-1) ?? null;
    const changes = [...(result.data.changelog?.histories ?? [])]
      .sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0))
      .slice(0, CHANGE_LIMIT)
      .map((history) => ({
        at: history.created,
        items: history.items.map((item) => ({ field: item.field, from: item.fromString ?? null, to: item.toString ?? null })),
      }));

    return {
      ok: true,
      status: result.status,
      data: {
        links,
        parent:
          parent === null
            ? null
            : {
                key: parent.key,
                type: parent.fields?.issuetype?.name ?? 'unknown',
                status: parent.fields?.status?.name ?? 'unknown',
                statusCategory: parent.fields?.status?.statusCategory.key ?? 'unknown',
              },
        sprint: sprint === null ? null : { name: sprint.name, state: sprint.state },
        changes,
        watcherCount: fields.data.watches?.watchCount ?? 0,
      },
    };
  },

  async findGroups(actor) {
    const result = await request(actor, route`/rest/api/3/groups/picker?maxResults=50`, {}, groupPickerSchema);
    if (!result.ok) return result;
    return { ok: true, status: result.status, data: result.data.groups.map((group) => group.name) };
  },

  async listProjects(actor) {
    // Everything the person can browse, not the first page: this list decides which ledger
    // entries someone who is not an approver may read.
    const all = await collectPages(async (startAt) => {
      const page = await request(actor, route`/rest/api/3/project/search?maxResults=${PROJECT_PAGE}&startAt=${startAt}&orderBy=name`, {}, projectSearchSchema);
      if (!page.ok) return { ok: false as const, failure: page };
      return { ok: true as const, values: page.data.values, isLast: page.data.isLast ?? page.data.values.length < PROJECT_PAGE };
    }, PROJECT_PAGES);
    if (!all.ok) return all.failure;
    return { ok: true, status: 200, data: all.values.map((project) => ({ key: project.key, name: project.name })) };
  },

  async userNames(actor, accountIds) {
    const ids = [...new Set(accountIds)].filter((id) => ACCOUNT_ID.test(id)).slice(0, 50);
    if (ids.length === 0) return { ok: true, status: 200, data: {} };
    const params = new URLSearchParams({ maxResults: '50' });
    for (const id of ids) params.append('accountId', id);
    const result = await request(actor, route`/rest/api/3/user/bulk?${params}`, {}, userBulkSchema);
    if (!result.ok) return result;
    const names: Record<string, string> = {};
    for (const user of result.data.values) {
      if (typeof user.displayName === 'string' && user.displayName !== '') names[user.accountId] = user.displayName;
    }
    return { ok: true, status: result.status, data: names };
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
