import { beforeEach, describe, expect, it } from 'vitest';
import { parseToolCall } from '../src/domain/tools/catalog';
import type { ToolCall, WriteTool } from '../src/domain/tools/catalog';
import { textToAdf } from '../src/jira/adf';
import { execute, prepare } from '../src/jira/executor';
import type { Prepared } from '../src/jira/executor';
import type { Actor } from '../src/jira/gateway';
import { FakeJira, adf } from './helpers/fake-jira';

const SESSION: Actor = { kind: 'session' };

const call = (tool: WriteTool, payload: unknown): ToolCall => {
  const parsed = parseToolCall(tool, payload);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.call;
};

let jira: FakeJira;
beforeEach(() => {
  jira = new FakeJira();
  jira.addIssue({ key: 'PROJ-1' });
});

async function prepared(toolCall: ToolCall, actor: Actor = SESSION): Promise<Prepared> {
  const result = await prepare(jira, actor, toolCall);
  if (!result.ok) throw new Error(`prepare failed: ${result.reason}`);
  return result.prepared;
}

describe('prepare: loading the target as the user', () => {
  const comment = call('add-comment', { issueKey: 'PROJ-1', body: 'hello' });

  it('reports the facts the policy needs', async () => {
    expect(await prepared(comment)).toMatchObject({
      projectKey: 'PROJ',
      issueKey: 'PROJ-1',
      issueType: 'Task',
      targetStatus: null,
      targetStatusCategory: null,
    });
  });

  it('collects the text on the issue: summary, description and recent comments, newest first', async () => {
    const issue = jira.issues.get('PROJ-1');
    issue?.comments.push({ id: '501', body: adf('first comment'), internal: false }, { id: '502', body: adf('second comment'), internal: false });
    const { targetTexts } = await prepared(comment);
    expect(targetTexts.map((item) => [item.source, item.text.text])).toEqual([
      ['summary', 'Fix the login page'],
      ['description', 'Users cannot log in on mobile.'],
      ['comment 502', 'second comment'],
      ['comment 501', 'first comment'],
    ]);
  });

  it('reads at most the 100 most recent comments', async () => {
    await prepared(comment);
    expect(jira.calls.find((item) => item.method === 'recentComments')?.args).toEqual(['PROJ-1', 100]);
  });

  it('still reads a comment that 20 newer ones have buried, and stops at the 100th', async () => {
    const issue = jira.issues.get('PROJ-1');
    for (let i = 1; i <= 101; i += 1) issue?.comments.push({ id: String(i), body: adf(`comment ${String(i)}`), internal: false });
    const { targetTexts } = await prepared(comment);
    const sources = targetTexts.map((item) => item.source);
    expect(sources).toContain('comment 81');
    expect(sources).toContain('comment 2');
    expect(sources).not.toContain('comment 1');
    expect(sources.filter((source) => source.startsWith('comment '))).toHaveLength(100);
  });

  it('runs every call as the given actor', async () => {
    const actor: Actor = { kind: 'impersonated', accountId: 'user-9' };
    await prepared(comment, actor);
    expect(jira.calls.length).toBeGreaterThan(0);
    expect(jira.calls.every((item) => item.actor === actor)).toBe(true);
  });

  it('refuses when the issue does not exist or cannot be seen', async () => {
    const result = await prepare(jira, SESSION, call('add-comment', { issueKey: 'PROJ-99', body: 'x' }));
    expect(result).toMatchObject({ ok: false, kind: 'refused', cause: 'not-found' });
    expect(jira.writes()).toEqual([]);
  });

  it.each([401, 403])('refuses when Jira answers %i for the issue', async (status) => {
    jira.failWith('getIssue', status);
    expect(await prepare(jira, SESSION, comment)).toMatchObject({ ok: false, kind: 'refused', cause: 'no-permission' });
  });

  it('refuses when the user lacks the permission the tool needs', async () => {
    jira.denied.add('ADD_COMMENTS');
    const result = await prepare(jira, SESSION, comment);
    expect(result).toMatchObject({ ok: false, kind: 'refused', cause: 'no-permission' });
    expect(jira.calls.find((item) => item.method === 'issuePermissions')?.args).toEqual(['PROJ-1', ['ADD_COMMENTS']]);
  });

  it.each(['getIssue', 'issuePermissions', 'recentComments'] as const)(
    'reports an error, not a refusal, when %s fails for another reason',
    async (method) => {
      jira.failWith(method, method === 'getIssue' ? 500 : null);
      expect(await prepare(jira, SESSION, comment)).toMatchObject({ ok: false, kind: 'error' });
    },
  );
});

describe('add-comment', () => {
  const comment = call('add-comment', { issueKey: 'PROJ-1', body: 'line one\nline two' });

  it('snapshots nothing before, and the new comment id after', async () => {
    const plan = await prepared(comment);
    expect(plan.before).toEqual({});
    const result = await execute(jira, SESSION, comment, plan);
    const [stored] = jira.issues.get('PROJ-1')?.comments ?? [];
    expect(stored?.body).toEqual(textToAdf('line one\nline two'));
    expect(result).toMatchObject({ ok: true, after: { commentId: stored?.id }, result: { issueKey: 'PROJ-1', commentId: stored?.id } });
  });

  it('posts a public comment in a software project', async () => {
    await execute(jira, SESSION, comment, await prepared(comment));
    expect(jira.issues.get('PROJ-1')?.comments[0]?.internal).toBe(false);
  });

  it('posts an internal note in a service project, so nothing reaches a customer unreviewed', async () => {
    jira.addIssue({ key: 'DESK-1', projectType: 'service_desk' });
    const desk = call('add-comment', { issueKey: 'DESK-1', body: 'note' });
    const result = await execute(jira, SESSION, desk, await prepared(desk));
    expect(jira.issues.get('DESK-1')?.comments[0]?.internal).toBe(true);
    expect(result).toMatchObject({ ok: true, result: { internal: true } });
  });

  it('reports a failed write with its status and Jira detail', async () => {
    const plan = await prepared(comment);
    jira.failWith('addComment', 400, 'Comment body is not valid');
    expect(await execute(jira, SESSION, comment, plan)).toEqual({
      ok: false,
      status: 400,
      error: 'HTTP_400',
      reason: 'Jira rejected the change to PROJ-1 (HTTP_400): Comment body is not valid',
    });
  });
});

describe('add-label', () => {
  const label = call('add-label', { issueKey: 'PROJ-1', label: 'triaged' });

  it('snapshots the labels before and after', async () => {
    const issue = jira.issues.get('PROJ-1');
    if (issue) issue.labels = ['backend'];
    const plan = await prepared(label);
    expect(plan.before).toEqual({ labels: ['backend'] });
    const result = await execute(jira, SESSION, label, plan);
    expect(result).toMatchObject({ ok: true, after: { labels: ['backend', 'triaged'] } });
    expect(jira.issues.get('PROJ-1')?.labels).toEqual(['backend', 'triaged']);
  });

  it('still reports success when the state cannot be read back', async () => {
    const plan = await prepared(label);
    jira.addLabel = async (actor, issueKey, value) => {
      jira.issues.get(issueKey)?.labels.push(value);
      jira.failWith('getIssue', 500);
      return { ok: true, status: 204, data: null };
    };
    expect(await execute(jira, SESSION, label, plan)).toMatchObject({ ok: true, after: { labels: ['triaged'] } });
  });
});

describe('update-field', () => {
  const update = (field: string, value: string) => call('update-field', { issueKey: 'PROJ-1', field, value });

  it.each([
    ['summary', 'New title', { summary: 'Fix the login page' }, { summary: 'New title' }],
    ['priority', 'High', { priority: 'Medium' }, { priority: 'High' }],
    ['dueDate', '2026-12-31', { dueDate: null }, { dueDate: '2026-12-31' }],
    ['assignee', 'acc-12345', { assignee: null }, { assignee: 'acc-12345' }],
    ['description', 'Rewritten.', { description: adf('Users cannot log in on mobile.') }, { description: textToAdf('Rewritten.') }],
  ])('changes %s and snapshots before and after', async (field, value, before, after) => {
    const toolCall = update(field, value);
    const plan = await prepared(toolCall);
    expect(plan.before).toEqual(before);
    expect(await execute(jira, SESSION, toolCall, plan)).toMatchObject({ ok: true, after });
    expect(jira.issues.get('PROJ-1')).toMatchObject(after);
  });

  it.each([
    ['dueDate', { dueDate: '2026-12-31' }, { dueDate: null }],
    ['assignee', { assignee: 'acc-12345' }, { assignee: null }],
    ['description', { description: adf('old') }, { description: null }],
  ])('clears %s when the value is empty', async (field, start, after) => {
    Object.assign(jira.issues.get('PROJ-1') ?? {}, start);
    const toolCall = update(field, '');
    expect(await execute(jira, SESSION, toolCall, await prepared(toolCall))).toMatchObject({ ok: true, after });
    expect(jira.issues.get('PROJ-1')).toMatchObject(after);
  });

  it('asks for the permissions the field needs', async () => {
    await prepared(update('assignee', ''));
    expect(jira.calls.find((item) => item.method === 'issuePermissions')?.args).toEqual(['PROJ-1', ['ASSIGN_ISSUES']]);
  });
});

describe('transition-issue', () => {
  it('resolves the status by name, whatever its case, and reports its category', async () => {
    const toolCall = call('transition-issue', { issueKey: 'PROJ-1', targetStatus: 'done' });
    const plan = await prepared(toolCall);
    expect(plan).toMatchObject({ targetStatus: 'Done', targetStatusCategory: 'done', before: { status: 'To Do' } });
    expect(await execute(jira, SESSION, toolCall, plan)).toMatchObject({ ok: true, after: { status: 'Done' } });
    expect(jira.issues.get('PROJ-1')?.status).toEqual({ name: 'Done', category: 'done' });
  });

  it('refuses a status the workflow does not offer from here, and says which are offered', async () => {
    const result = await prepare(jira, SESSION, call('transition-issue', { issueKey: 'PROJ-1', targetStatus: 'Released' }));
    expect(result).toMatchObject({ ok: false, kind: 'refused', cause: 'not-possible' });
    if (!result.ok) expect(result.reason).toContain('In Progress, Done');
  });

  it('refuses when the issue is already in that status', async () => {
    const result = await prepare(jira, SESSION, call('transition-issue', { issueKey: 'PROJ-1', targetStatus: 'to do' }));
    expect(result).toMatchObject({ ok: false, kind: 'refused', cause: 'not-possible' });
  });
});

describe('create-issue', () => {
  const create = (overrides: object = {}) =>
    call('create-issue', { projectKey: 'PROJ', issueType: 'bug', summary: 'Crash on save', description: 'Steps...', ...overrides });

  it('checks the project and the issue type, and has no issue text to scan', async () => {
    const plan = await prepared(create());
    expect(plan).toMatchObject({ projectKey: 'PROJ', issueKey: null, issueType: 'Bug', before: {}, targetTexts: [] });
    expect(jira.calls.find((item) => item.method === 'projectPermissions')?.args).toEqual(['PROJ', ['BROWSE_PROJECTS', 'CREATE_ISSUES']]);
  });

  it('creates the issue and reports its key', async () => {
    const toolCall = create();
    const result = await execute(jira, SESSION, toolCall, await prepared(toolCall));
    expect(result).toMatchObject({ ok: true, after: { issueKey: 'PROJ-2' }, result: { issueKey: 'PROJ-2' } });
    expect(jira.issues.get('PROJ-2')).toMatchObject({ issueType: 'Bug', summary: 'Crash on save', description: textToAdf('Steps...') });
  });

  it('creates an issue without a description when none is given', async () => {
    const toolCall = create({ description: '' });
    await execute(jira, SESSION, toolCall, await prepared(toolCall));
    expect(jira.issues.get('PROJ-2')?.description).toBeNull();
  });

  it('refuses a project that does not exist or cannot be seen', async () => {
    expect(await prepare(jira, SESSION, create({ projectKey: 'NOPE' }))).toMatchObject({ ok: false, kind: 'refused', cause: 'not-found' });
    jira.denied.add('BROWSE_PROJECTS');
    expect(await prepare(jira, SESSION, create())).toMatchObject({ ok: false, kind: 'refused', cause: 'not-found' });
  });

  it('refuses when the user cannot create issues there', async () => {
    jira.denied.add('CREATE_ISSUES');
    expect(await prepare(jira, SESSION, create())).toMatchObject({ ok: false, kind: 'refused', cause: 'no-permission' });
  });

  it('refuses an issue type the project does not have, and says which it has', async () => {
    const result = await prepare(jira, SESSION, create({ issueType: 'Epic' }));
    expect(result).toMatchObject({ ok: false, kind: 'refused', cause: 'not-possible' });
    if (!result.ok) expect(result.reason).toContain('Task, Bug, Story');
  });
});
