import api, { route } from '@forge/api';
import { z } from 'zod';
import type { AdfDoc } from './adf';
import type { Identity, IssueRef, JiraPort, JiraResult } from './port';

type Route = ReturnType<typeof route>;

interface RequestInit {
  method?: 'GET' | 'POST';
  body?: unknown;
}

function requesterFor(identity: Identity, accountId: string) {
  switch (identity) {
    case 'user-session':
      return api.asUser();
    case 'user-impersonated':
      return api.asUser(accountId);
    case 'app':
      return api.asApp();
  }
}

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

async function request<T>(
  identity: Identity,
  accountId: string,
  path: Route,
  init: RequestInit,
  schema: z.ZodType<T> | null,
): Promise<JiraResult<T>> {
  try {
    const response = await requesterFor(identity, accountId).requestJira(path, {
      method: init.method ?? 'GET',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    if (!response.ok) {
      return { ok: false, status: response.status, error: `HTTP_${response.status}` };
    }
    if (schema === null) {
      return { ok: true, status: response.status, data: null as T };
    }
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) {
      return { ok: false, status: response.status, error: 'UNEXPECTED_RESPONSE_SHAPE' };
    }
    return { ok: true, status: response.status, data: parsed.data };
  } catch (error) {
    return { ok: false, status: null, error: errorCode(error) };
  }
}

const issueSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  fields: z.object({ project: z.object({ id: z.string().min(1) }) }),
});

const commentSchema = z.object({ id: z.string().min(1) });

const permissionGrantsSchema = z.object({
  projectPermissions: z.array(
    z.object({
      permission: z.string(),
      issues: z.array(z.number()),
    }),
  ),
});

export const jiraClient: JiraPort = {
  async readIssue(identity, accountId, issueKey): Promise<JiraResult<IssueRef>> {
    const result = await request(
      identity,
      accountId,
      route`/rest/api/3/issue/${issueKey}?fields=project`,
      {},
      issueSchema,
    );
    if (!result.ok) return result;
    const { id, key, fields } = result.data;
    return { ok: true, status: result.status, data: { id, key, projectId: fields.project.id } };
  },

  createComment(identity, accountId, issueKey, body: AdfDoc) {
    return request(
      identity,
      accountId,
      route`/rest/api/3/issue/${issueKey}/comment`,
      { method: 'POST', body: { body } },
      commentSchema,
    );
  },

  async grantedIssuePermissions(accountId, issueId, permissions) {
    const numericId = Number(issueId);
    if (!Number.isSafeInteger(numericId)) {
      return { ok: false, status: null, error: 'NON_NUMERIC_ISSUE_ID' };
    }
    const result = await request(
      'app',
      accountId,
      route`/rest/api/3/permissions/check`,
      {
        method: 'POST',
        body: { accountId, projectPermissions: [{ permissions: [...permissions], issues: [numericId] }] },
      },
      permissionGrantsSchema,
    );
    if (!result.ok) return result;
    const granted = result.data.projectPermissions
      .filter((grant) => grant.issues.includes(numericId))
      .map((grant) => grant.permission);
    return { ok: true, status: result.status, data: granted };
  },

  notifyUser(issueKey, accountId, subject, textBody) {
    return request<null>(
      'app',
      accountId,
      route`/rest/api/3/issue/${issueKey}/notify`,
      { method: 'POST', body: { subject, textBody, to: { users: [{ accountId }] } } },
      null,
    );
  },
};
