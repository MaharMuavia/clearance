import { describe, expect, it } from 'vitest';
import { mayDecide, mayRevert } from '../src/domain/requests/authorize';
import { boundCall, changedFields, sameTarget } from '../src/domain/requests/binding';
import { canTransition, isOverdue } from '../src/domain/requests/lifecycle';
import { REQUEST_STATUSES } from '../src/domain/requests/model';
import type { HoldRequest, RequestStatus } from '../src/domain/requests/model';
import { parseToolCall, payloadHash } from '../src/domain/tools/catalog';

const T0 = Date.UTC(2026, 11, 15, 9, 0, 0);

function held(overrides: Partial<HoldRequest> = {}): HoldRequest {
  const parsed = parseToolCall('update-field', { issueKey: 'PROJ-1', field: 'priority', value: 'High' });
  if (!parsed.ok) throw new Error('fixture');
  return {
    id: 'req-1',
    status: 'pending',
    requester: 'acc-alice',
    agentLabel: null,
    tool: 'update-field',
    projectKey: 'PROJ',
    issueKey: 'PROJ-1',
    inputs: { ...parsed.call.inputs },
    payloadHash: payloadHash(parsed.call),
    ruleId: null,
    reason: 'No rule covers this.',
    hits: [],
    before: { priority: 'Medium' },
    createdAt: T0,
    expiresAt: T0 + 72 * 3_600_000,
    decidedAt: null,
    decidedBy: null,
    decisionNote: null,
    executedAt: null,
    failureReason: null,
    ...overrides,
  };
}

describe('the hold lifecycle', () => {
  const LEGAL: Array<[RequestStatus, RequestStatus]> = [
    ['pending', 'approved'],
    ['pending', 'rejected'],
    ['pending', 'expired'],
    ['approved', 'executed'],
    ['approved', 'failed'],
  ];

  it.each(LEGAL)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it('refuses every other transition', () => {
    const legal = new Set(LEGAL.map(([from, to]) => `${from}>${to}`));
    const illegal: string[] = [];
    for (const from of REQUEST_STATUSES) {
      for (const to of REQUEST_STATUSES) {
        if (!legal.has(`${from}>${to}`)) {
          illegal.push(`${from}>${to}`);
          expect(canTransition(from, to), `${from} -> ${to}`).toBe(false);
        }
      }
    }
    expect(illegal).toHaveLength(REQUEST_STATUSES.length ** 2 - LEGAL.length);
  });

  it('has no way out of a final status', () => {
    for (const final of ['rejected', 'expired', 'executed', 'failed'] as const) {
      expect(REQUEST_STATUSES.some((to) => canTransition(final, to))).toBe(false);
    }
  });

  it('counts a pending request as overdue from its expiry time on', () => {
    const request = held();
    expect(isOverdue(request, request.expiresAt - 1)).toBe(false);
    expect(isOverdue(request, request.expiresAt)).toBe(true);
    expect(isOverdue(held({ status: 'executed' }), request.expiresAt + 1)).toBe(false);
  });
});

describe('payload binding', () => {
  it('rebuilds the exact call that was held', () => {
    const bound = boundCall(held());
    expect(bound).toMatchObject({ ok: true, call: { tool: 'update-field', inputs: { issueKey: 'PROJ-1', field: 'priority', value: 'High' } } });
  });

  it('refuses when a stored input was altered', () => {
    const request = held();
    request.inputs.value = 'Lowest';
    expect(boundCall(request)).toMatchObject({ ok: false, code: 'PAYLOAD_MISMATCH' });
  });

  it('refuses when the stored target was altered', () => {
    const request = held();
    request.inputs.issueKey = 'PROJ-2';
    expect(boundCall(request)).toMatchObject({ ok: false, code: 'PAYLOAD_MISMATCH' });
  });

  it('refuses when the stored tool was altered', () => {
    expect(boundCall(held({ tool: 'add-label' }))).toMatchObject({ ok: false, code: 'PAYLOAD_MISMATCH' });
    expect(boundCall(held({ tool: 'delete-everything' }))).toMatchObject({ ok: false, code: 'PAYLOAD_MISMATCH' });
  });

  it('refuses when the stored hash was altered', () => {
    expect(boundCall(held({ payloadHash: 'f'.repeat(64) }))).toMatchObject({ ok: false, code: 'PAYLOAD_MISMATCH' });
  });
});

describe('target binding', () => {
  it('treats equal snapshots as the same whatever the key order', () => {
    expect(sameTarget({ a: 1, b: ['x', 'y'] }, { b: ['x', 'y'], a: 1 })).toBe(true);
    expect(sameTarget({}, {})).toBe(true);
  });

  it('sees a changed value', () => {
    expect(sameTarget({ priority: 'Medium' }, { priority: 'High' })).toBe(false);
    expect(sameTarget({ labels: ['a'] }, { labels: ['a', 'b'] })).toBe(false);
    expect(sameTarget({ description: null }, { description: { type: 'doc' } })).toBe(false);
  });

  it('names the fields that changed', () => {
    expect(changedFields({ priority: 'Medium', summary: 'x' }, { priority: 'High', summary: 'x' })).toEqual(['priority']);
    expect(changedFields({ a: 1 }, { b: 1 })).toEqual(['a', 'b']);
    expect(changedFields({ a: 1 }, { a: 1 })).toEqual([]);
  });
});

describe('who may decide a request', () => {
  const base = { isAdmin: false, groups: ['change-approvers'], approversGroup: 'change-approvers', fourEyes: true, approver: 'acc-bob', requester: 'acc-alice' };

  it('lets a member of the approvers group decide', () => {
    expect(mayDecide(base)).toEqual({ ok: true });
  });

  it('lets a Jira admin decide without the group', () => {
    expect(mayDecide({ ...base, isAdmin: true, groups: [] })).toEqual({ ok: true });
  });

  it('blocks someone who is neither', () => {
    expect(mayDecide({ ...base, groups: ['jira-software-users'] })).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
  });

  it('blocks everyone but admins when no approvers group is configured', () => {
    expect(mayDecide({ ...base, approversGroup: null })).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
    expect(mayDecide({ ...base, approversGroup: null, isAdmin: true })).toEqual({ ok: true });
  });

  it('blocks approving your own request, admin or not', () => {
    expect(mayDecide({ ...base, approver: 'acc-alice' })).toMatchObject({ ok: false, code: 'SELF_APPROVAL' });
    expect(mayDecide({ ...base, approver: 'acc-alice', isAdmin: true })).toMatchObject({ ok: false, code: 'SELF_APPROVAL' });
  });

  it('allows it when four-eyes is switched off', () => {
    expect(mayDecide({ ...base, approver: 'acc-alice', fourEyes: false })).toEqual({ ok: true });
  });

  it('never lets four-eyes being off replace the approver role', () => {
    expect(mayDecide({ ...base, approver: 'acc-alice', fourEyes: false, groups: [] })).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
  });

  it('applies the same role check to reverts', () => {
    expect(mayRevert({ isAdmin: false, groups: ['change-approvers'], approversGroup: 'change-approvers' })).toEqual({ ok: true });
    expect(mayRevert({ isAdmin: true, groups: [], approversGroup: null })).toEqual({ ok: true });
    expect(mayRevert({ isAdmin: false, groups: [], approversGroup: 'change-approvers' })).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
  });
});
