import { describe, expect, it } from 'vitest';
import { checkRevert, planRevert } from '../src/domain/revert/plan';
import type { RevertPlan } from '../src/domain/revert/plan';

const doc = (text: string) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

function plan(tool: string, before: object, after: object): RevertPlan {
  const result = planRevert(tool, before as never, after as never);
  if (!result.ok) throw new Error(`expected a plan, got ${result.code}`);
  return result.plan;
}

describe('planning a revert', () => {
  it('restores the previous value of an updated field', () => {
    expect(plan('update-field', { priority: 'Medium' }, { priority: 'High' })).toEqual({
      kind: 'set-field',
      field: 'priority',
      restore: 'Medium',
      expected: 'High',
    });
  });

  it('can restore an empty due date, assignee and description', () => {
    expect(plan('update-field', { dueDate: null }, { dueDate: '2027-01-15' })).toMatchObject({ field: 'dueDate', restore: null });
    expect(plan('update-field', { assignee: null }, { assignee: 'acc-12345' })).toMatchObject({ field: 'assignee', restore: null });
    expect(plan('update-field', { description: null }, { description: doc('New') })).toMatchObject({ field: 'description', restore: null });
  });

  it('restores a description as the document it was', () => {
    expect(plan('update-field', { description: doc('Old') }, { description: doc('New') })).toMatchObject({
      restore: doc('Old'),
      expected: doc('New'),
    });
  });

  it('removes the label that was added', () => {
    expect(plan('add-label', { labels: ['a'] }, { labels: ['a', 'triaged'] })).toEqual({ kind: 'remove-label', label: 'triaged' });
  });

  it('deletes the comment that was added', () => {
    expect(plan('add-comment', {}, { commentId: '10042' })).toEqual({ kind: 'delete-comment', commentId: '10042' });
  });

  it('has nothing to undo when the write changed nothing', () => {
    expect(planRevert('add-label', { labels: ['a'] }, { labels: ['a'] })).toMatchObject({ ok: false, code: 'NOTHING_TO_REVERT' });
    expect(planRevert('update-field', { priority: 'High' }, { priority: 'High' })).toMatchObject({ ok: false, code: 'NOTHING_TO_REVERT' });
  });

  it('refuses the tools that cannot be undone', () => {
    expect(planRevert('transition-issue', { status: 'To Do' }, { status: 'Done' })).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
    expect(planRevert('create-issue', {}, { issueKey: 'PROJ-9' })).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
    expect(planRevert('something-else', {}, {})).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
  });

  it('refuses a snapshot it cannot read', () => {
    expect(planRevert('update-field', {}, {})).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
    expect(planRevert('update-field', { priority: 'a', summary: 'b' }, { priority: 'c', summary: 'd' })).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
    expect(planRevert('update-field', { colour: 'red' }, { colour: 'blue' })).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
    expect(planRevert('add-comment', {}, {})).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
    expect(planRevert('add-label', { labels: [] }, { labels: ['a', 'b'] })).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
  });

  it('refuses to restore a priority that was empty', () => {
    expect(planRevert('update-field', { priority: null }, { priority: 'High' })).toMatchObject({ ok: false, code: 'NOT_REVERSIBLE' });
  });
});

describe('checking a revert against the issue as it is now', () => {
  it('passes when the field still holds what the agent wrote', () => {
    expect(checkRevert(plan('update-field', { priority: 'Medium' }, { priority: 'High' }), { kind: 'field', value: 'High' })).toEqual({ ok: true });
  });

  it('reports a conflict, with both values, when the field has changed since', () => {
    expect(checkRevert(plan('update-field', { priority: 'Medium' }, { priority: 'High' }), { kind: 'field', value: 'Low' })).toEqual({
      ok: false,
      code: 'REVERT_CONFLICT',
      expected: 'High',
      current: 'Low',
    });
  });

  it('compares documents by content, not by identity', () => {
    const p = plan('update-field', { description: doc('Old') }, { description: doc('New') });
    expect(checkRevert(p, { kind: 'field', value: doc('New') })).toEqual({ ok: true });
    expect(checkRevert(p, { kind: 'field', value: doc('Edited by a person') })).toMatchObject({ ok: false, code: 'REVERT_CONFLICT' });
  });

  it('passes for a label that is still there, whatever else was added', () => {
    const p = plan('add-label', { labels: [] }, { labels: ['triaged'] });
    expect(checkRevert(p, { kind: 'labels', labels: ['triaged', 'later'] })).toEqual({ ok: true });
  });

  it('reports a conflict when the label is already gone', () => {
    const p = plan('add-label', { labels: [] }, { labels: ['triaged'] });
    expect(checkRevert(p, { kind: 'labels', labels: ['later'] })).toMatchObject({ ok: false, code: 'REVERT_CONFLICT', expected: 'triaged' });
  });

  it('reports a conflict when the comment is already gone', () => {
    const p = plan('add-comment', {}, { commentId: '10042' });
    expect(checkRevert(p, { kind: 'comment', exists: true })).toEqual({ ok: true });
    expect(checkRevert(p, { kind: 'comment', exists: false })).toMatchObject({ ok: false, code: 'REVERT_CONFLICT' });
  });

  it('reports a conflict when it was given the wrong kind of state', () => {
    const p = plan('add-comment', {}, { commentId: '10042' });
    expect(checkRevert(p, { kind: 'labels', labels: [] })).toMatchObject({ ok: false, code: 'REVERT_CONFLICT' });
  });
});
