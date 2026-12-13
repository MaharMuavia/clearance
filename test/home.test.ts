import { beforeEach, describe, expect, it } from 'vitest';
import { summarise } from '../src/domain/overview';
import type { CountRow } from '../src/domain/overview';
import { displayDiff } from '../src/domain/requests/display-diff';
import { DEFAULT_SETTINGS, parseSettings } from '../src/domain/settings';
import { runWriteTool } from '../src/pipeline/run';
import { SAMPLE_LABEL, createSample, getHome, listMine, setupOptions, setupStep } from '../src/resolvers/home';
import { getApproval, listApprovals } from '../src/resolvers/views';
import { adf } from './helpers/fake-jira';
import { T0, world } from './helpers/memory-stores';
import type { World } from './helpers/memory-stores';

const ALICE = { accountId: 'acc-alice' };
const BOB = { accountId: 'acc-bob' };
const DAY = 86_400_000;

let w: World;
beforeEach(() => {
  w = world();
  w.jira.addIssue({ key: 'PROJ-1' });
  w.jira.sessionIsAdmin = true;
  w.jira.people.set('acc-alice', 'Alice Example');
  w.jira.people.set('acc-bob', 'Bob Example');
  w.jira.allGroups = ['jira-software-users', 'change-approvers'];
});

const row = (overrides: Partial<CountRow>): CountRow => ({ tool: 'add-comment', actor: 'acc-alice', decision: 'cleared', enforced: true, day: Math.floor(T0 / DAY), n: 1, ...overrides });

describe('the overview numbers', () => {
  it('counts verdicts, and keeps what monitor mode let through apart', () => {
    const rows = [
      row({ n: 4 }),
      row({ decision: 'held', tool: 'update-field', n: 2 }),
      row({ decision: 'refused', n: 1 }),
      row({ decision: 'held', enforced: false, n: 3 }),
      row({ decision: 'refused', enforced: false, n: 1 }),
    ];
    expect(summarise(rows, rows, T0).week).toEqual({ cleared: 4, held: 2, refused: 1, notEnforced: 4, total: 11 });
  });

  it('gives seven days, oldest first, with empty days at zero', () => {
    const today = Math.floor(T0 / DAY);
    const overview = summarise([row({ n: 2 }), row({ day: today - 6, decision: 'held', n: 5 }), row({ day: today - 9, n: 100 })], [], T0);
    expect(overview.series).toHaveLength(7);
    expect(overview.series[0]).toEqual({ day: (today - 6) * DAY, cleared: 0, held: 5, refused: 0, notEnforced: 0 });
    expect(overview.series[6]).toMatchObject({ day: today * DAY, cleared: 2 });
    expect(overview.series[3]).toMatchObject({ cleared: 0, held: 0, refused: 0 });
  });

  it('ranks tools and callers by how often they appear', () => {
    const rows = [row({ n: 2 }), row({ tool: 'update-field', actor: 'acc-bob', n: 7 }), row({ tool: 'update-field', n: 1 }), row({ tool: null, n: 50 })];
    const overview = summarise(rows, [], T0);
    expect(overview.topTools).toEqual([
      { name: 'update-field', n: 8 },
      { name: 'add-comment', n: 2 },
    ]);
    expect(overview.topCallers[0]).toEqual({ accountId: 'acc-alice', n: 53 });
  });

  it('is all zeros for an empty ledger', () => {
    const overview = summarise([], [], T0);
    expect(overview.day).toEqual({ cleared: 0, held: 0, refused: 0, notEnforced: 0, total: 0 });
    expect(overview.topTools).toEqual([]);
  });
});

describe('the before and after of a held change', () => {
  it('shows a field update as old text and new text', () => {
    expect(displayDiff('update-field', { issueKey: 'PROJ-1', field: 'priority', value: 'High' }, { priority: 'Medium' })).toEqual([
      { field: 'priority', before: 'Medium', after: 'High' },
    ]);
  });

  it('reads a rich-text description as plain text, and an empty one as nothing', () => {
    const before = { description: adf('Users cannot log in on mobile.') as never };
    expect(displayDiff('update-field', { issueKey: 'PROJ-1', field: 'description', value: 'New text' }, before)).toEqual([
      { field: 'description', before: 'Users cannot log in on mobile.', after: 'New text' },
    ]);
    expect(displayDiff('update-field', { issueKey: 'PROJ-1', field: 'dueDate', value: '' }, { dueDate: '2027-01-15' })).toEqual([
      { field: 'dueDate', before: '2027-01-15', after: null },
    ]);
  });

  it('shows a comment, a label, a transition and a new issue', () => {
    expect(displayDiff('add-comment', { issueKey: 'PROJ-1', body: 'Hello' }, {})).toEqual([{ field: 'comment', before: null, after: 'Hello' }]);
    expect(displayDiff('add-label', { issueKey: 'PROJ-1', label: 'urgent' }, { labels: ['a', 'b'] })).toEqual([{ field: 'labels', before: 'a, b', after: 'a, b, urgent' }]);
    expect(displayDiff('transition-issue', { issueKey: 'PROJ-1', targetStatus: 'Done' }, { status: 'To Do' })).toEqual([{ field: 'status', before: 'To Do', after: 'Done' }]);
    expect(displayDiff('create-issue', { projectKey: 'PROJ', issueType: 'Bug', summary: 'S', description: '' }, {})).toEqual([
      { field: 'issue type', before: null, after: 'Bug' },
      { field: 'summary', before: null, after: 'S' },
      { field: 'description', before: null, after: null },
    ]);
  });

  it('gives nothing for a tool it does not know', () => {
    expect(displayDiff('delete-everything', {}, {})).toEqual([]);
  });
});

describe('setup', () => {
  it('starts with the rules seeded and two choices still to make', async () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ setupApprovers: false, setupMode: false });
    expect(parseSettings({ setupApprovers: 'yes' }).setupApprovers).toBe(false);
    const home = await getHome(w.deps, BOB);
    expect(home).toMatchObject({ ok: true, setup: { rules: 8, approversChosen: false, modeChosen: false, complete: false, approversGroup: null, mode: 'enforce' } });
  });

  it('is only for Jira admins', async () => {
    w.jira.sessionIsAdmin = false;
    expect(await getHome(w.deps, BOB)).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(await setupStep(w.deps, { step: 'mode', mode: 'monitor' }, BOB)).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(await setupOptions(w.deps, BOB)).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(await createSample(w.deps, { projectKey: 'PROJ' }, BOB)).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(await getHome(w.deps, null)).toMatchObject({ ok: false });
    expect(w.settings).toEqual(DEFAULT_SETTINGS);
    expect(w.entries).toHaveLength(0);
  });

  it('records the approvers group and the mode, each in the ledger', async () => {
    expect(await setupStep(w.deps, { step: 'approvers', group: 'change-approvers' }, BOB)).toMatchObject({ ok: true });
    expect(w.settings).toMatchObject({ approversGroup: 'change-approvers', setupApprovers: true });
    expect(await setupStep(w.deps, { step: 'mode', mode: 'monitor' }, BOB)).toMatchObject({ ok: true });
    expect(w.settings).toMatchObject({ mode: 'monitor', setupMode: true });
    expect(w.entries.map((entry) => [entry.event, entry.actor])).toEqual([
      ['settings-change', 'acc-bob'],
      ['settings-change', 'acc-bob'],
    ]);
    expect(await getHome(w.deps, BOB)).toMatchObject({ ok: true, setup: { complete: true, approversGroup: 'change-approvers', mode: 'monitor' } });
  });

  it('accepts "Jira admins only" as the choice of approvers', async () => {
    expect(await setupStep(w.deps, { step: 'approvers', group: null }, BOB)).toMatchObject({ ok: true });
    expect(w.settings).toMatchObject({ approversGroup: null, setupApprovers: true });
  });

  it('refuses a group Jira does not have, and anything else it does not understand', async () => {
    expect(await setupStep(w.deps, { step: 'approvers', group: 'no-such-group' }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await setupStep(w.deps, { step: 'mode', mode: 'off' }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await setupStep(w.deps, { step: 'reviewBoard', value: true }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(w.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('seeds the default rules when there are none', async () => {
    w.rules.length = 0;
    expect(await getHome(w.deps, BOB)).toMatchObject({ ok: true, setup: { rules: 0, complete: false } });
    expect(await setupStep(w.deps, { step: 'rules' }, BOB)).toMatchObject({ ok: true });
    expect(w.seeded).toBe(1);
  });

  it('offers the groups and the projects to choose from', async () => {
    expect(await setupOptions(w.deps, BOB)).toEqual({
      ok: true,
      groups: ['change-approvers', 'jira-software-users'],
      projects: [{ key: 'PROJ', name: 'PROJ project' }],
    });
  });
});

describe('the overview', () => {
  it('is empty, not broken, on a new site', async () => {
    const home = await getHome(w.deps, BOB);
    expect(home).toMatchObject({
      ok: true,
      overview: { day: { total: 0 }, week: { total: 0 }, topTools: [], topCallers: [] },
      pending: 0,
      chain: null,
      recent: [],
    });
  });

  it('counts what went through the pipeline and names the callers', async () => {
    await runWriteTool(w.deps, 'add-comment', { issueKey: 'PROJ-1', body: 'Looks good.' }, ALICE);
    await runWriteTool(w.deps, 'add-comment', { issueKey: 'PROJ-1', body: 'key AKIAIOSFODNN7EXAMPLE' }, ALICE);
    await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'priority', value: 'High' }, ALICE);
    const home = await getHome(w.deps, BOB);
    if (!home.ok) throw new Error(home.reason);
    expect(home.overview.day).toEqual({ cleared: 1, held: 1, refused: 1, notEnforced: 0, total: 3 });
    expect(home.overview.topCallers).toEqual([{ accountId: 'acc-alice', n: 3 }]);
    expect(home.people).toMatchObject({ 'acc-alice': 'Alice Example' });
    expect(home.pending).toBe(1);
    expect(home.recent[0]).toMatchObject({ event: 'decision', decision: 'held', tool: 'update-field', issue: 'PROJ-1', sample: false, outcome: null });
    expect(home.recent.find((entry) => entry.event === 'execution')?.outcome).toBe('done');
    expect(home.recent[0]?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(home.recent.map((entry) => entry.seq)).toEqual([4, 3, 2, 1]);
  });

  it('carries no issue content', async () => {
    await runWriteTool(w.deps, 'add-comment', { issueKey: 'PROJ-1', body: 'ZEBRA-CROSSING-7731' }, ALICE);
    expect(JSON.stringify(await getHome(w.deps, BOB))).not.toContain('ZEBRA');
  });

  it('reports the last chain check', async () => {
    w.lastCheck = { id: 'c1', ts: T0 - 1000, ok: true, checked: 12, headSeq: 12, headHash: 'a'.repeat(64), breakSeq: null, breakReason: null, triggeredBy: 'system' };
    expect(await getHome(w.deps, BOB)).toMatchObject({ ok: true, chain: { ok: true, at: T0 - 1000, checked: 12, breakSeq: null } });
  });

  it('still answers when names cannot be read', async () => {
    await runWriteTool(w.deps, 'add-comment', { issueKey: 'PROJ-1', body: 'Looks good.' }, ALICE);
    w.jira.failWith('userNames', 403);
    expect(await getHome(w.deps, BOB)).toMatchObject({ ok: true, people: {} });
  });
});

describe('the sample scenario', () => {
  it('creates two labelled issues and sends three real calls through the pipeline', async () => {
    const result = await createSample(w.deps, { projectKey: 'PROJ' }, BOB);
    if (!result.ok) throw new Error(result.reason);
    expect(result.issues).toHaveLength(2);
    expect(result.calls.map((call) => call.status)).toEqual(['executed', 'refused', 'held']);

    const [clean, tainted] = result.issues.map((key) => w.jira.issues.get(key));
    expect(clean?.summary).toMatch(/^\[Sample\] /);
    expect(tainted?.summary).toMatch(/^\[Sample\] /);
    expect(clean?.labels).toContain('clearance-sample');
    expect(tainted?.labels).toContain('clearance-sample');
    expect(clean?.comments).toHaveLength(1);

    expect(w.entries.filter((entry) => entry.event === 'decision').map((entry) => entry.decision)).toEqual(['cleared', 'refused', 'held']);
    expect(w.entries.every((entry) => entry.agentLabel === SAMPLE_LABEL)).toBe(true);
    const [request] = [...w.requests.values()];
    expect(request?.hits.map((hit) => hit.signal)).toContain('target.hidden-text');
  });

  it('shows up on Home, marked as sample', async () => {
    await createSample(w.deps, { projectKey: 'PROJ' }, BOB);
    const home = await getHome(w.deps, BOB);
    if (!home.ok) throw new Error(home.reason);
    expect(home.pending).toBe(1);
    expect(home.overview.day).toMatchObject({ cleared: 1, held: 1, refused: 1 });
    expect(home.recent.every((entry) => entry.sample)).toBe(true);
  });

  it('creates nothing in a project that does not exist', async () => {
    expect(await createSample(w.deps, { projectKey: 'NOPE' }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await createSample(w.deps, { projectKey: 'proj; drop' }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(w.jira.issues.size).toBe(1);
    expect(w.entries).toHaveLength(0);
  });

  it('says so when Jira will not create the issues', async () => {
    w.jira.failWith('createIssue', 400, 'Field required');
    expect(await createSample(w.deps, { projectKey: 'PROJ' }, BOB)).toMatchObject({ ok: false, code: 'ERROR' });
    expect(w.entries).toHaveLength(0);
  });
});

describe('my requests', () => {
  it('lists only the caller\u{2019}s own held changes, without their content, to anyone', async () => {
    w.jira.sessionIsAdmin = false;
    await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'summary', value: 'ZEBRA-CROSSING-7731' }, ALICE);
    await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'priority', value: 'High' }, BOB);
    const mine = await listMine(w.deps, ALICE);
    if (!mine.ok) throw new Error(mine.reason);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({ requester: 'acc-alice', tool: 'update-field', status: 'pending' });
    expect(JSON.stringify(mine)).not.toContain('ZEBRA');
    expect(await listMine(w.deps, null)).toMatchObject({ ok: false });
  });
});

describe('what the approval screens get on top', () => {
  it('names the people and shows the before and after', async () => {
    w.jira.sessionIsAdmin = false;
    const held = await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'priority', value: 'High' }, ALICE);
    w.jira.sessionIsAdmin = true;
    const list = await listApprovals(w.deps, { filter: 'pending' }, BOB);
    expect(list).toMatchObject({ ok: true, people: { 'acc-alice': 'Alice Example' } });
    const view = await getApproval(w.deps, { requestId: held.requestId }, BOB);
    expect(view).toMatchObject({
      ok: true,
      request: { diff: [{ field: 'priority', before: 'Medium', after: 'High' }] },
      people: { 'acc-alice': 'Alice Example' },
    });
  });
});
