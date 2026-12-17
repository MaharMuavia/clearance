import { beforeEach, describe, expect, it } from 'vitest';
import { verifyChain } from '../src/domain/ledger/verify';
import { approveRequest } from '../src/pipeline/decide-request';
import { revertChange } from '../src/pipeline/revert';
import { runWriteTool } from '../src/pipeline/run';
import { T0, world } from './helpers/memory-stores';
import { seenNow } from './helpers/review';
import type { World } from './helpers/memory-stores';

const ALICE = { accountId: 'acc-alice' };
const BOB = { accountId: 'acc-bob' };

let w: World;
beforeEach(() => {
  w = world();
  w.jira.addIssue({ key: 'PROJ-1' });
  // A site whose policy lets agents change fields without a hold.
  w.addRule({ id: 'allow-fields', match: { tools: ['update-field'] } as never });
});

/** Alice's agent makes a change that is cleared and executed. Resolves to the execution's seq. */
async function executed(tool: Parameters<typeof runWriteTool>[1], payload: object): Promise<number> {
  w.jira.sessionIsAdmin = false;
  const result = await runWriteTool(w.deps, tool, payload, ALICE);
  expect(result.status).toBe('executed');
  return result.ledger.at(-1) as number;
}
function revert(seq: unknown, by: { accountId: string } | null = BOB, admin = true) {
  w.jira.sessionIsAdmin = admin;
  return revertChange(w.deps, { seq }, by);
}
const events = (event: string) => w.entries.filter((entry) => entry.event === event);
const issue = () => w.jira.issues.get('PROJ-1');

describe('reverting a cleared field update', () => {
  let seq: number;
  beforeEach(async () => {
    seq = await executed('update-field', { issueKey: 'PROJ-1', field: 'priority', value: 'High' });
    w.clock.now = T0 + 60_000;
  });

  it('puts the previous value back', async () => {
    expect(issue()?.priority).toBe('High');
    const result = await revert(seq);
    expect(result).toMatchObject({ ok: true, code: 'REVERTED', seq });
    expect(issue()?.priority).toBe('Medium');
  });

  it('runs as the person who clicked, not as the original requester', async () => {
    await revert(seq);
    const writes = w.jira.calls.filter((call) => call.method === 'setFields');
    expect(writes.at(-1)?.actor).toEqual({ kind: 'session' });
  });

  it('appends a revert entry that points at the original, and never edits it', async () => {
    const original = structuredClone(w.entries.find((entry) => entry.seq === seq));
    const result = await revert(seq);
    const [row] = events('revert');
    expect(row).toMatchObject({ actor: 'acc-bob', refSeq: seq, tool: 'update-field', target: { project: 'PROJ', issue: 'PROJ-1' }, detail: { kind: 'set-field', field: 'priority' } });
    expect(events('execution').at(-1)).toMatchObject({ actor: 'acc-bob', refSeq: row?.seq, detail: { ok: true } });
    expect(result.ledger).toEqual([row?.seq, events('execution').at(-1)?.seq]);
    expect(w.entries.find((entry) => entry.seq === seq)).toEqual(original);
    expect(verifyChain(w.entries).ok).toBe(true);
  });

  it('marks the snapshot as reverted, so it cannot be reverted twice', async () => {
    await revert(seq);
    expect(w.snapshots[0]?.revertedSeq).toBe(events('revert')[0]?.seq);
    expect(await revert(seq)).toMatchObject({ ok: false, code: 'ALREADY_REVERTED' });
    expect(events('revert')).toHaveLength(1);
  });

  it('lets only one of two simultaneous reverts change Jira', async () => {
    w.jira.sessionIsAdmin = true;
    const results = await Promise.all([revertChange(w.deps, { seq }, BOB), revertChange(w.deps, { seq }, { accountId: 'acc-carol' })]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)?.code).toBe('ALREADY_REVERTED');
    expect(w.jira.calls.filter((call) => call.method === 'setFields')).toHaveLength(2);
    expect(issue()?.priority).toBe('Medium');
  });

  it('refuses, showing both values, when the field was changed again since', async () => {
    const target = issue();
    if (target === undefined) throw new Error('fixture');
    target.priority = 'Low';
    const result = await revert(seq);
    expect(result).toMatchObject({ ok: false, code: 'REVERT_CONFLICT', expected: 'High', current: 'Low' });
    expect(issue()?.priority).toBe('Low');
    expect(events('revert')).toHaveLength(0);
    expect(w.snapshots[0]?.revertedSeq).toBeNull();
  });

  it('is refused for a user who is neither admin nor approver', async () => {
    expect(await revert(seq, BOB, false)).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
    expect(issue()?.priority).toBe('High');
  });

  it('is open to a member of the approvers group', async () => {
    w.settings.approversGroup = 'change-approvers';
    w.jira.groups = ['change-approvers'];
    expect(await revert(seq, BOB, false)).toMatchObject({ ok: true, code: 'REVERTED' });
  });

  it('can be tried again after Jira rejects the write', async () => {
    w.jira.failWith('setFields', 403);
    const failed = await revert(seq);
    expect(failed).toMatchObject({ ok: false, code: 'FAILED' });
    expect(w.snapshots[0]?.revertedSeq).toBeNull();
    expect(events('execution').at(-1)).toMatchObject({ refSeq: events('revert')[0]?.seq, detail: { ok: false, status: 403 } });
    w.jira.failures.clear();
    expect(await revert(seq)).toMatchObject({ ok: true, code: 'REVERTED' });
    expect(issue()?.priority).toBe('Medium');
  });

  it('says so when the snapshot has been purged', async () => {
    w.snapshots.splice(0);
    expect(await revert(seq)).toMatchObject({ ok: false, code: 'SNAPSHOT_GONE' });
  });

  it('changes nothing if the revert cannot be recorded first', async () => {
    w.breakLedger();
    expect(await revert(seq)).toMatchObject({ ok: false, code: 'ERROR' });
    expect(issue()?.priority).toBe('High');
    expect(w.snapshots[0]?.revertedSeq).toBeNull();
  });
});

describe('what can be reverted', () => {
  it('removes a label the agent added and leaves the others', async () => {
    const seq = await executed('add-label', { issueKey: 'PROJ-1', label: 'triaged' });
    issue()?.labels.push('later');
    expect(await revert(seq)).toMatchObject({ ok: true, code: 'REVERTED' });
    expect(issue()?.labels).toEqual(['later']);
  });

  it('deletes a comment the agent added', async () => {
    const seq = await executed('add-comment', { issueKey: 'PROJ-1', body: 'Looks good.' });
    expect(issue()?.comments).toHaveLength(1);
    expect(await revert(seq)).toMatchObject({ ok: true, code: 'REVERTED' });
    expect(issue()?.comments).toHaveLength(0);
  });

  it('reports a conflict when the comment was already deleted', async () => {
    const seq = await executed('add-comment', { issueKey: 'PROJ-1', body: 'Looks good.' });
    const target = issue();
    if (target === undefined) throw new Error('fixture');
    target.comments = [];
    expect(await revert(seq)).toMatchObject({ ok: false, code: 'REVERT_CONFLICT' });
  });

  it('reverts a change that was held and then approved', async () => {
    w.rules.splice(w.rules.findIndex((item) => item.rule.id === 'allow-fields'), 1);
    w.jira.sessionIsAdmin = false;
    const held = await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'summary', value: 'New title' }, ALICE);
    w.jira.sessionIsAdmin = true;
    const approved = await approveRequest(w.deps, { requestId: held.requestId, note: 'ok', seen: seenNow(w, held.requestId as string) }, BOB);
    expect(approved.code).toBe('EXECUTED');
    expect(await revert(approved.ledger.at(-1))).toMatchObject({ ok: true, code: 'REVERTED' });
    expect(issue()?.summary).toBe('Fix the login page');
    expect(events('revert')[0]?.requestId).toBe(held.requestId);
  });

  it('refuses a transition', async () => {
    w.addRule({ id: 'allow-moves', match: { tools: ['transition-issue'] } as never });
    const seq = await executed('transition-issue', { issueKey: 'PROJ-1', targetStatus: 'In Progress' });
    expect(await revert(seq)).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
  });

  it('refuses an entry that is not an execution, a failed one, and a revert’s own execution', async () => {
    const seq = await executed('update-field', { issueKey: 'PROJ-1', field: 'priority', value: 'High' });
    expect(await revert(seq - 1)).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
    const done = await revert(seq);
    expect(await revert(done.ledger.at(-1))).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
  });

  it('reports an unknown entry as not found, and refuses malformed input', async () => {
    expect(await revert(9_999)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await revert('7')).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await revert(1, null)).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
  });
});
