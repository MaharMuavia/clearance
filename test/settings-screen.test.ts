import { beforeEach, describe, expect, it } from 'vitest';
import { runWriteTool } from '../src/pipeline/run';
import { getIssueActivity } from '../src/resolvers/issue';
import { getSettings, saveSettings } from '../src/resolvers/settings';
import { T0, world } from './helpers/memory-stores';
import type { World } from './helpers/memory-stores';

const ALICE = { accountId: 'acc-alice' };
const BOB = { accountId: 'acc-bob' };
const CAROL = { accountId: 'acc-carol' };

let w: World;
beforeEach(() => {
  w = world();
  w.jira.addIssue({ key: 'PROJ-1' });
  w.jira.sessionIsAdmin = true;
  w.jira.allGroups = ['jira-software-users', 'change-approvers'];
});

describe('the Settings page', () => {
  it('shows the settings an admin can change, the groups and the models on offer', async () => {
    const view = await getSettings(w.deps, ALICE);
    if (!view.ok) throw new Error(view.reason);
    expect(view.settings).toEqual({
      mode: 'enforce',
      defaultEffect: 'hold',
      holdExpiryHours: 72,
      approversGroup: null,
      fourEyes: true,
      notifyApprovers: true,
      snapshotRetentionDays: 30,
      reviewBoard: false,
      boardModel: 'claude-haiku-5-5',
      boardTokenBudget: 20_000,
    });
    expect(view.groups).toEqual(['change-approvers', 'jira-software-users']);
    expect(view.models.map((model) => model.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5']);
  });

  it('reports zero spend when the review board has never run', async () => {
    const view = await getSettings(w.deps, ALICE);
    expect(view).toMatchObject({ ok: true, spend: { briefs: 0, inputTokens: 0, outputTokens: 0, usd: 0, byModel: [] } });
  });

  it('adds up what the review board has used, priced per model', async () => {
    const brief = (model: string, inputTokens: number, outputTokens: number) => ({ requestId: `r-${model}-${inputTokens}-${outputTokens}`, status: 'complete' as const, brief: null, model, inputTokens, outputTokens, createdAt: T0, updatedAt: T0 });
    for (const stored of [brief('claude-haiku-5-5', 1_000_000, 200_000), brief('claude-haiku-5-5', 1_000_000, 0), brief('claude-sonnet-5-5', 500_000, 100_000)]) {
      w.briefs.set(stored.requestId, stored);
    }
    const view = await getSettings(w.deps, ALICE);
    if (!view.ok) throw new Error(view.reason);
    expect(view.spend).toMatchObject({ briefs: 3, inputTokens: 2_500_000, outputTokens: 300_000 });
    // haiku: 10 input credits + 1 output credit; sonnet: 10 input credits + 2 output credits.
    expect(view.spend.usd).toBeCloseTo(10 * 0.1 + 1 * 0.5 + 10 * 0.1 + 2 * 0.5, 6);
    expect(view.spend.byModel).toHaveLength(2);
  });

  it('says so when a model the board used is no longer priced', async () => {
    w.briefs.set('r-1', { requestId: 'r-1', status: 'complete', brief: null, model: 'claude-retired-1', inputTokens: 10, outputTokens: 10, createdAt: T0, updatedAt: T0 });
    const view = await getSettings(w.deps, ALICE);
    expect(view).toMatchObject({ ok: true, spend: { usd: null, byModel: [{ model: 'claude-retired-1', usd: null }] } });
  });

  it('saves a change, records it in the ledger first, and reports what is now stored', async () => {
    const saved = await saveSettings(w.deps, { mode: 'monitor', holdExpiryHours: 24, approversGroup: 'change-approvers' }, ALICE);
    expect(saved).toMatchObject({ ok: true, code: 'SAVED', settings: { mode: 'monitor', holdExpiryHours: 24, approversGroup: 'change-approvers' } });
    expect(w.settings).toMatchObject({ mode: 'monitor', holdExpiryHours: 24, approversGroup: 'change-approvers' });
    expect(w.entries.at(-1)).toMatchObject({ event: 'settings-change', actor: 'acc-alice', detail: { changes: { mode: { from: 'enforce', to: 'monitor' } } } });
  });

  it('records nothing when nothing changed', async () => {
    expect(await saveSettings(w.deps, { mode: 'enforce' }, ALICE)).toMatchObject({ ok: true, code: 'UNCHANGED' });
    expect(w.entries.length).toBe(0);
  });

  it('rejects values and fields it does not accept', async () => {
    expect(await saveSettings(w.deps, { holdExpiryHours: 0 }, ALICE)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await saveSettings(w.deps, { boardModel: 'gpt-4' }, ALICE)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await saveSettings(w.deps, { setupMode: false }, ALICE)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await saveSettings(w.deps, { approversGroup: 'no-such-group' }, ALICE)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await saveSettings(w.deps, { boardModel: 'claude-opus-9' }, ALICE)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(w.entries.length).toBe(0);
    expect(w.settings.holdExpiryHours).toBe(72);
  });

  it('is for Jira admins only', async () => {
    w.jira.sessionIsAdmin = false;
    expect(await getSettings(w.deps, ALICE)).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(await saveSettings(w.deps, { mode: 'monitor' }, ALICE)).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(w.settings.mode).toBe('enforce');
  });
});

const panel = (issueKey: string) => ({ extension: { type: 'jira:issuePanel', issue: { key: issueKey } } });

describe('agent activity on an issue', () => {
  let heldId: string;
  beforeEach(async () => {
    w.jira.sessionIsAdmin = false;
    w.jira.addIssue({ key: 'PROJ-2' });
    await runWriteTool(w.deps, 'add-comment', { issueKey: 'PROJ-1', body: 'First.' }, ALICE);
    const held = await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'summary', value: 'Checkout is down' }, ALICE);
    heldId = held.requestId as string;
    await runWriteTool(w.deps, 'add-comment', { issueKey: 'PROJ-2', body: 'Other issue.' }, ALICE);
  });

  it('shows an approver the pending change in full, and this issue\'s entries only', async () => {
    w.jira.sessionIsAdmin = true;
    const view = await getIssueActivity(w.deps, {}, BOB, panel('PROJ-1'));
    if (!view.ok) throw new Error(view.reason);
    expect(view).toMatchObject({ issueKey: 'PROJ-1', approver: true });
    expect(view.pending).toHaveLength(1);
    expect(view.pending[0]?.item).toMatchObject({ id: heldId, status: 'pending', tool: 'update-field' });
    expect(view.pending[0]?.detail).toMatchObject({ canDecide: true, diff: [{ field: 'summary', after: 'Checkout is down' }] });
    expect(view.entries.map((entry) => entry.issue)).toEqual(['PROJ-1', 'PROJ-1', 'PROJ-1']);
    expect(view.entries.find((entry) => entry.event === 'execution')?.revert).toBe('available');
  });

  it('shows the requester their own pending change', async () => {
    const view = await getIssueActivity(w.deps, {}, ALICE, panel('PROJ-1'));
    if (!view.ok) throw new Error(view.reason);
    expect(view.approver).toBe(false);
    expect(view.pending[0]?.detail).toMatchObject({ canDecide: false });
  });

  it('tells anyone else that a change is waiting, without its content', async () => {
    const view = await getIssueActivity(w.deps, {}, CAROL, panel('PROJ-1'));
    if (!view.ok) throw new Error(view.reason);
    expect(view.pending).toHaveLength(1);
    expect(view.pending[0]?.detail).toBeNull();
    expect(JSON.stringify(view)).not.toContain('Checkout is down');
    expect(view.entries.every((entry) => entry.revert === 'none')).toBe(true);
  });

  it('leaves out a hold whose time has passed', async () => {
    w.clock.now += 73 * 3_600_000;
    expect(await getIssueActivity(w.deps, {}, CAROL, panel('PROJ-1'))).toMatchObject({ ok: true, pending: [] });
  });

  it('takes the issue from the panel\'s own context, never from the page', async () => {
    const view = await getIssueActivity(w.deps, { issueKey: 'PROJ-1' }, CAROL, panel('PROJ-2'));
    expect(view).toMatchObject({ ok: true, issueKey: 'PROJ-2', pending: [] });
    expect(await getIssueActivity(w.deps, { issueKey: 'PROJ-1' }, CAROL, {})).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('shows nothing for an issue the person cannot see', async () => {
    expect(await getIssueActivity(w.deps, {}, CAROL, panel('NOPE-1'))).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    w.jira.failWith('getIssue', 403);
    expect(await getIssueActivity(w.deps, {}, CAROL, panel('PROJ-1'))).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await getIssueActivity(w.deps, {}, null, panel('PROJ-1'))).toMatchObject({ ok: false });
  });
});
