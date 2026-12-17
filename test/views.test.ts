import { beforeEach, describe, expect, it } from 'vitest';
import { resolverCaller } from '../src/actions/context';
import { approveRequest } from '../src/pipeline/decide-request';
import { runWriteTool } from '../src/pipeline/run';
import { getApproval, listApprovals, whoAmI } from '../src/resolvers/views';
import { seenNow } from './helpers/review';
import { T0, world } from './helpers/memory-stores';
import type { World } from './helpers/memory-stores';

const ALICE = { accountId: 'acc-alice' };
const BOB = { accountId: 'acc-bob' };
const CAROL = { accountId: 'acc-carol' };
const SECRET_FREE = 'Customer escalation: checkout is down';

let w: World;
let id: string;
beforeEach(async () => {
  w = world();
  w.jira.addIssue({ key: 'PROJ-1' });
  const held = await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'summary', value: SECRET_FREE, agentLabel: 'Triage bot' }, ALICE);
  id = held.requestId as string;
});

const admin = (on: boolean) => {
  w.jira.sessionIsAdmin = on;
};

describe('the caller of a resolver', () => {
  it('is read from the invocation context', () => {
    expect(resolverCaller({ accountId: 'acc-bob', cloudId: 'c1' })).toEqual({ accountId: 'acc-bob' });
  });

  it('is nobody when the context has no account', () => {
    expect(resolverCaller({ cloudId: 'c1' })).toBeNull();
    expect(resolverCaller({ accountId: '' })).toBeNull();
    expect(resolverCaller(undefined)).toBeNull();
  });
});

describe('whoAmI', () => {
  it('reports the role and the settings the screen needs', async () => {
    admin(true);
    expect(await whoAmI(w.deps, BOB)).toMatchObject({ ok: true, accountId: 'acc-bob', isAdmin: true, isApprover: true, mode: 'enforce' });
    admin(false);
    expect(await whoAmI(w.deps, BOB)).toMatchObject({ ok: true, isAdmin: false, isApprover: false });
  });

  it('refuses an unidentified caller', async () => {
    expect(await whoAmI(w.deps, null)).toMatchObject({ ok: false });
  });

  it('says nothing about the settings beyond the mode', async () => {
    const me = await whoAmI(w.deps, BOB);
    expect(Object.keys(me).sort()).toEqual(['accountId', 'isAdmin', 'isApprover', 'mode', 'ok']);
  });
});

describe('the approvals queue', () => {
  it('is closed to users who are not approvers', async () => {
    admin(false);
    expect(await listApprovals(w.deps, { filter: 'pending' }, CAROL)).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
  });

  it('lists pending requests for an approver, without any content', async () => {
    admin(true);
    const result = await listApprovals(w.deps, { filter: 'pending' }, BOB);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ id, status: 'pending', tool: 'update-field', issueKey: 'PROJ-1', requester: 'acc-alice', agentLabel: 'Triage bot' });
    expect(JSON.stringify(result)).not.toContain('checkout is down');
  });

  it('shows an overdue request as expired, under the expired filter', async () => {
    admin(true);
    w.clock.now = T0 + 73 * 3_600_000;
    const pending = await listApprovals(w.deps, { filter: 'pending' }, BOB);
    const expired = await listApprovals(w.deps, { filter: 'expired' }, BOB);
    expect(pending).toMatchObject({ ok: true, items: [] });
    expect(expired.ok && expired.items[0]).toMatchObject({ id, status: 'expired' });
  });

  it('lists decided requests under their own filter', async () => {
    admin(true);
    await approveRequest(w.deps, { requestId: id, note: 'ok', seen: seenNow(w, id) }, BOB);
    const decided = await listApprovals(w.deps, { filter: 'decided' }, BOB);
    expect(decided.ok && decided.items[0]).toMatchObject({ id, status: 'executed', decidedBy: 'acc-bob' });
    expect(await listApprovals(w.deps, { filter: 'nonsense' }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });
});

describe('one request in full', () => {
  it('shows an approver the payload, the before values, the signals and the rule', async () => {
    admin(true);
    const result = await getApproval(w.deps, { requestId: id }, BOB);
    expect(result).toMatchObject({
      ok: true,
      request: {
        id,
        status: 'pending',
        inputs: { issueKey: 'PROJ-1', field: 'summary', value: SECRET_FREE },
        before: { summary: 'Fix the login page' },
        reversible: true,
        canDecide: true,
      },
    });
  });

  it('tells the requester they cannot decide their own request while four-eyes is on', async () => {
    admin(true);
    const own = await getApproval(w.deps, { requestId: id }, ALICE);
    expect(own.ok && own.request.canDecide).toBe(false);
    w.settings.fourEyes = false;
    const relaxed = await getApproval(w.deps, { requestId: id }, ALICE);
    expect(relaxed.ok && relaxed.request.canDecide).toBe(true);
  });

  it('carries the fingerprint of what it shows, which changes when the issue does', async () => {
    admin(true);
    const first = await getApproval(w.deps, { requestId: id }, BOB);
    expect(first.ok && first.request.reviewHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.ok && first.request.reviewHash).toBe(seenNow(w, id));
    const target = w.jira.issues.get('PROJ-1');
    if (target === undefined) throw new Error('fixture');
    target.summary = 'Renamed by a person';
    await approveRequest(w.deps, { requestId: id, note: 'ok', seen: seenNow(w, id) }, BOB); // TARGET_CHANGED refreshes it
    const second = await getApproval(w.deps, { requestId: id }, BOB);
    expect(second.ok && second.request.reviewHash).not.toBe(first.ok && first.request.reviewHash);
  });

  it('lets the requester see their own request without being an approver', async () => {
    admin(false);
    const result = await getApproval(w.deps, { requestId: id }, ALICE);
    expect(result).toMatchObject({ ok: true, request: { id, canDecide: false } });
  });

  it('looks like it does not exist to anyone else', async () => {
    admin(false);
    expect(await getApproval(w.deps, { requestId: id }, CAROL)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await getApproval(w.deps, { requestId: 'nope' }, CAROL)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
});
