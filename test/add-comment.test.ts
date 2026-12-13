import { describe, expect, it } from 'vitest';
import { runAddComment } from '../src/actions/add-comment';
import type { Identity, IssueRef, JiraPort, JiraResult } from '../src/jira/port';

const ISSUE: IssueRef = { id: '10001', key: 'PROJ-1', projectId: '10000' };
const CONTEXT = { principal: { accountId: 'user-1' } };
const PAYLOAD = { issueKey: 'PROJ-1', body: 'Looks good' };

const ok = <T>(data: T, status = 200): JiraResult<T> => ({ ok: true, status, data });
const fail = (status: number | null, error = status === null ? 'THROWN' : `HTTP_${status}`): JiraResult<never> => ({
  ok: false,
  status,
  error,
});

interface Script {
  read?: Partial<Record<Identity, JiraResult<IssueRef>>>;
  write?: Partial<Record<Identity, JiraResult<{ id: string }>>>;
  granted?: JiraResult<string[]>;
}

function fakeJira(script: Script) {
  const calls: string[] = [];
  const port: JiraPort = {
    async readIssue(identity) {
      calls.push(`read:${identity}`);
      return script.read?.[identity] ?? ok(ISSUE);
    },
    async createComment(identity) {
      calls.push(`write:${identity}`);
      return script.write?.[identity] ?? ok({ id: 'c-1' }, 201);
    },
    async grantedIssuePermissions() {
      calls.push('permission-check');
      return script.granted ?? ok(['BROWSE_PROJECTS', 'ADD_COMMENTS']);
    },
    async notifyUser() {
      calls.push('notify');
      return ok(null, 204);
    },
  };
  return { port, calls };
}

describe('runAddComment', () => {
  it('writes as the session user when that identity works', async () => {
    const { port, calls } = fakeJira({});
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result).toMatchObject({ status: 'executed', issueKey: 'PROJ-1', commentId: 'c-1', executedAs: 'user-session' });
    expect(calls).toEqual(['read:user-session', 'write:user-session']);
  });

  it('refuses invalid input without calling Jira', async () => {
    const { port, calls } = fakeJira({});
    const result = await runAddComment(port, { issueKey: 'nope', body: 'x' }, CONTEXT);
    expect(result.status).toBe('refused');
    expect(calls).toEqual([]);
  });

  it('refuses when the caller cannot be identified, and ignores an accountId passed as an input', async () => {
    const { port, calls } = fakeJira({});
    const result = await runAddComment(port, { ...PAYLOAD, accountId: 'attacker' }, {});
    expect(result.status).toBe('refused');
    expect(calls).toEqual([]);
  });

  it('refuses on 404 for a user identity and never falls through to the app', async () => {
    const { port, calls } = fakeJira({ read: { 'user-session': fail(404) } });
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result.status).toBe('refused');
    expect(calls).toEqual(['read:user-session']);
  });

  it('falls through to impersonation when the session identity is unavailable', async () => {
    const { port, calls } = fakeJira({ read: { 'user-session': fail(null) } });
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result).toMatchObject({ status: 'executed', executedAs: 'user-impersonated' });
    expect(calls).toEqual(['read:user-session', 'read:user-impersonated', 'write:user-impersonated']);
  });

  it('uses the app only after proving the caller holds the permissions', async () => {
    const { port, calls } = fakeJira({ read: { 'user-session': fail(401), 'user-impersonated': fail(403) } });
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result).toMatchObject({ status: 'executed', executedAs: 'app' });
    expect(calls).toEqual(['read:user-session', 'read:user-impersonated', 'read:app', 'permission-check', 'write:app']);
  });

  it('refuses as the app when the caller lacks the comment permission', async () => {
    const { port, calls } = fakeJira({
      read: { 'user-session': fail(401), 'user-impersonated': fail(401) },
      granted: ok(['BROWSE_PROJECTS']),
    });
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result.status).toBe('refused');
    expect(calls).not.toContain('write:app');
  });

  it('does not write as the app when the permission check itself fails', async () => {
    const { port, calls } = fakeJira({
      read: { 'user-session': fail(401), 'user-impersonated': fail(401) },
      granted: fail(403),
    });
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result.status).toBe('error');
    expect(calls).not.toContain('write:app');
  });

  it('a user who can read but not comment is refused, not escalated', async () => {
    const { port, calls } = fakeJira({
      write: { 'user-session': fail(403), 'user-impersonated': fail(403) },
      granted: ok(['BROWSE_PROJECTS']),
    });
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result.status).toBe('refused');
    expect(calls).not.toContain('write:app');
  });

  it('reports a Jira failure that is not about identity as an error', async () => {
    const { port } = fakeJira({ write: { 'user-session': fail(400) } });
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result).toMatchObject({ status: 'error' });
    expect(result.attempts.at(-1)).toMatchObject({ identity: 'user-session', step: 'write', status: 400 });
  });

  it('reports an error when no identity can reach Jira', async () => {
    const { port } = fakeJira({
      read: { 'user-session': fail(null), 'user-impersonated': fail(null), app: fail(null) },
    });
    const result = await runAddComment(port, PAYLOAD, CONTEXT);
    expect(result.status).toBe('error');
    expect(result.attempts).toHaveLength(3);
  });
});
