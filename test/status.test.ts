import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, applySettingsPatch, parseSettings } from '../src/domain/settings';
import { runWriteTool } from '../src/pipeline/run';
import { changeSettings } from '../src/pipeline/settings';
import { getRequestStatus, listMyRequests } from '../src/pipeline/status';
import { T0, world } from './helpers/memory-stores';
import type { World } from './helpers/memory-stores';

const ALICE = { accountId: 'acc-alice' };
const BOB = { accountId: 'acc-bob' };
const HOUR = 3_600_000;

let w: World;
let requestId: string;
beforeEach(async () => {
  w = world();
  w.jira.addIssue({ key: 'PROJ-1' });
  const held = await runWriteTool(w.deps, 'transition-issue', { issueKey: 'PROJ-1', targetStatus: 'Done' }, ALICE);
  requestId = held.requestId ?? '';
});

describe('get-request-status', () => {
  it('reports a pending request with the rule, its reason and what to do', async () => {
    const result = await getRequestStatus(w.deps, { requestId }, ALICE);
    expect(result).toMatchObject({
      status: 'pending',
      requestId,
      decision: 'held',
      rule: 'Hold transitions to Done',
      reason: 'Closing work needs a human sign-off.',
      note: null,
      tool: 'transition-issue',
      issueKey: 'PROJ-1',
      createdAt: new Date(T0).toISOString(),
      expiresAt: new Date(T0 + 72 * HOUR).toISOString(),
    });
    expect(result.next).toMatch(/do not retry/i);
  });

  it.each([
    ['approved', 'approved', {}, /check again/i],
    ['executed', 'executed', { decisionNote: 'Go ahead.' }, /has been made/i],
    ['rejected', 'rejected', { decisionNote: 'Not this sprint.' }, /do not retry/i],
    ['failed', 'failed', { failureReason: 'Jira rejected the change (HTTP_400)' }, /failed/i],
  ] as const)('reports a request that is %s', async (_name, status, patch, next) => {
    const request = w.requests.get(requestId);
    if (request === undefined) throw new Error('no request');
    Object.assign(request, { status, decidedBy: 'acc-carol', decidedAt: T0 + HOUR, ...patch });
    const result = await getRequestStatus(w.deps, { requestId }, ALICE);
    expect(result.status).toBe(status);
    expect(result.next).toMatch(next);
    expect(result.note).toBe('decisionNote' in patch ? patch.decisionNote : null);
    if ('failureReason' in patch) expect(result.reason).toContain(patch.failureReason);
    expect(result.decidedAt).toBe(new Date(T0 + HOUR).toISOString());
  });

  it('reports a pending request as expired once its time has run out', async () => {
    w.clock.now = T0 + 73 * HOUR;
    const result = await getRequestStatus(w.deps, { requestId }, ALICE);
    expect(result.status).toBe('expired');
    expect(result.next).toMatch(/nothing was changed/i);
  });

  it('accepts the id with stray spaces', async () => {
    expect((await getRequestStatus(w.deps, { requestId: ` ${requestId} ` }, ALICE)).status).toBe('pending');
  });

  it.each([
    ['another user\u{2019}s request', () => ({ requestId }), BOB],
    ['an unknown id', () => ({ requestId: 'id-9999' }), ALICE],
    ['a malformed id', () => ({ requestId: 'x; DROP TABLE requests' }), ALICE],
    ['a missing id', () => ({}), ALICE],
    ['an unknown caller', () => ({ requestId }), null],
  ])('answers not-found for %s, without saying which', async (_name, payload, caller) => {
    const result = await getRequestStatus(w.deps, payload(), caller);
    expect(result).toMatchObject({ status: 'not-found', decision: null, rule: null });
    expect(JSON.stringify(result)).not.toContain('Closing work');
  });

  it('falls back to the rule id when the rule has since been deleted', async () => {
    w.rules.splice(0, w.rules.length);
    expect((await getRequestStatus(w.deps, { requestId }, ALICE)).rule).toBe('default-04');
  });
});

describe('list-my-requests', () => {
  it('lists only the caller\u{2019}s requests, newest first', async () => {
    w.clock.now = T0 + HOUR;
    const second = await runWriteTool(w.deps, 'create-issue', { projectKey: 'PROJ', issueType: 'Bug', summary: 'S' }, ALICE);
    await runWriteTool(w.deps, 'create-issue', { projectKey: 'PROJ', issueType: 'Bug', summary: 'Bob\u{2019}s' }, BOB);
    const result = await listMyRequests(w.deps, {}, ALICE);
    expect(result.status).toBe('ok');
    expect(result.requests).toEqual([
      expect.objectContaining({ requestId: second.requestId, status: 'pending', tool: 'create-issue', issueKey: null, projectKey: 'PROJ' }),
      expect.objectContaining({ requestId, status: 'pending', tool: 'transition-issue', issueKey: 'PROJ-1' }),
    ]);
  });

  it('never includes the content of a request', async () => {
    await runWriteTool(w.deps, 'create-issue', { projectKey: 'PROJ', issueType: 'Bug', summary: 'Quarterly numbers' }, ALICE);
    expect(JSON.stringify(await listMyRequests(w.deps, {}, ALICE))).not.toContain('Quarterly');
  });

  it('honours a limit between 1 and 20, and defaults to 10', async () => {
    for (let i = 0; i < 24; i += 1) {
      w.clock.now += 1000;
      await runWriteTool(w.deps, 'create-issue', { projectKey: 'PROJ', issueType: 'Bug', summary: `Issue ${i}` }, ALICE);
    }
    expect((await listMyRequests(w.deps, {}, ALICE)).requests).toHaveLength(10);
    expect((await listMyRequests(w.deps, { limit: 3 }, ALICE)).requests).toHaveLength(3);
    expect((await listMyRequests(w.deps, { limit: 500 }, ALICE)).requests).toHaveLength(20);
    expect((await listMyRequests(w.deps, { limit: -1 }, ALICE)).requests).toHaveLength(10);
  });

  it('shows an overdue pending request as expired', async () => {
    w.clock.now = T0 + 80 * HOUR;
    expect((await listMyRequests(w.deps, {}, ALICE)).requests[0]).toMatchObject({ status: 'expired' });
  });

  it('returns nothing for an unknown caller', async () => {
    expect(await listMyRequests(w.deps, {}, null)).toMatchObject({ status: 'error', requests: [] });
  });
});

describe('settings', () => {
  it('start strict', () => {
    expect(DEFAULT_SETTINGS).toEqual({ mode: 'enforce', defaultEffect: 'hold', holdExpiryHours: 72 });
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('fall back field by field when a stored value is unreadable', () => {
    expect(parseSettings({ mode: 'monitor', defaultEffect: 'everything', holdExpiryHours: 0 })).toEqual({
      mode: 'monitor',
      defaultEffect: 'hold',
      holdExpiryHours: 72,
    });
    expect(parseSettings('monitor')).toEqual(DEFAULT_SETTINGS);
  });

  it('report exactly what a change alters', () => {
    expect(applySettingsPatch(DEFAULT_SETTINGS, { mode: 'monitor', holdExpiryHours: 72 })).toEqual({
      ok: true,
      settings: { ...DEFAULT_SETTINGS, mode: 'monitor' },
      changes: { mode: { from: 'enforce', to: 'monitor' } },
    });
  });

  it.each([[{ mode: 'off' }], [{ holdExpiryHours: 100_000 }], [{ unknown: true }], ['monitor'], [null]])('reject %j', (patch) => {
    expect(applySettingsPatch(DEFAULT_SETTINGS, patch).ok).toBe(false);
  });

  describe('changing them', () => {
    const store = () => {
      let saved: unknown = { ...w.settings };
      return {
        load: async () => parseSettings(saved),
        save: async (value: unknown) => {
          saved = value;
        },
      };
    };

    it('saves the change and records it in the ledger', async () => {
      const settings = store();
      const before = w.entries.length;
      const result = await changeSettings({ settings, ledger: w.deps.ledger, now: w.deps.now }, { mode: 'monitor' }, 'acc-admin');
      expect(result).toEqual({ ok: true, settings: { ...DEFAULT_SETTINGS, mode: 'monitor' }, changed: true });
      expect(await settings.load()).toMatchObject({ mode: 'monitor' });
      expect(w.entries.slice(before)).toEqual([
        expect.objectContaining({
          event: 'settings-change',
          actor: 'acc-admin',
          tool: null,
          decision: null,
          detail: { changes: { mode: { from: 'enforce', to: 'monitor' } } },
        }),
      ]);
    });

    it('does nothing when nothing changes', async () => {
      const before = w.entries.length;
      const result = await changeSettings({ settings: store(), ledger: w.deps.ledger, now: w.deps.now }, { mode: 'enforce' }, 'acc-admin');
      expect(result).toMatchObject({ ok: true, changed: false });
      expect(w.entries).toHaveLength(before);
    });

    it('keeps the old settings when the change cannot be recorded', async () => {
      const settings = store();
      w.breakLedger();
      await expect(changeSettings({ settings, ledger: w.deps.ledger, now: w.deps.now }, { mode: 'monitor' }, 'acc-admin')).rejects.toThrow();
      expect(await settings.load()).toMatchObject({ mode: 'enforce' });
    });

    it('rejects an invalid change', async () => {
      const result = await changeSettings({ settings: store(), ledger: w.deps.ledger, now: w.deps.now }, { mode: 'off' }, 'acc-admin');
      expect(result.ok).toBe(false);
    });
  });
});
