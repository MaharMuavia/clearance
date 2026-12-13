import { canonicalJson } from '../ledger/canonical';
import type { Json } from '../ledger/canonical';
import { UPDATE_FIELDS } from '../tools/catalog';
import type { UpdateField } from '../tools/catalog';

/**
 * Working out how to undo an executed write from its stored snapshot, and whether it is
 * still safe to. Pure: no Jira calls here.
 *
 * A revert only runs when the issue still holds what the agent wrote. If a person has
 * changed the value since, undoing the agent's write would silently undo theirs too.
 */

type Snapshot = { [key: string]: Json };

export type RevertPlan =
  | { kind: 'set-field'; field: UpdateField; restore: Json; expected: Json }
  | { kind: 'remove-label'; label: string }
  | { kind: 'delete-comment'; commentId: string };

export type PlanResult =
  | { ok: true; plan: RevertPlan }
  | { ok: false; code: 'NOT_REVERSIBLE' | 'NOTHING_TO_REVERT'; reason: string };

const notReversible = (reason: string): PlanResult => ({ ok: false, code: 'NOT_REVERSIBLE', reason });
const nothing: PlanResult = { ok: false, code: 'NOTHING_TO_REVERT', reason: 'This write did not change anything, so there is nothing to undo.' };

const stringList = (value: Json | undefined): string[] | null =>
  Array.isArray(value) && value.every((item): item is string => typeof item === 'string') ? value : null;

export function planRevert(tool: string, before: Snapshot, after: Snapshot): PlanResult {
  switch (tool) {
    case 'update-field': {
      const keys = Object.keys(after);
      const key = keys[0];
      const field = UPDATE_FIELDS.find((candidate) => candidate === key);
      if (keys.length !== 1 || field === undefined || !(field in before) || Object.keys(before).length !== 1) {
        return notReversible('The stored snapshot of this change cannot be read.');
      }
      const restore = before[field] ?? null;
      const expected = after[field] ?? null;
      if (canonicalJson(restore) === canonicalJson(expected)) return nothing;
      if (field === 'priority' && restore === null) return notReversible('The issue had no priority before, and Jira cannot clear one.');
      return { ok: true, plan: { kind: 'set-field', field, restore, expected } };
    }

    case 'add-label': {
      const was = stringList(before.labels);
      const now = stringList(after.labels);
      if (was === null || now === null) return notReversible('The stored snapshot of this change cannot be read.');
      const added = now.filter((label) => !was.includes(label));
      if (added.length === 0) return nothing;
      const [label] = added;
      if (added.length !== 1 || label === undefined) return notReversible('The stored snapshot of this change cannot be read.');
      return { ok: true, plan: { kind: 'remove-label', label } };
    }

    case 'add-comment': {
      const commentId = after.commentId;
      if (typeof commentId !== 'string' || commentId === '') return notReversible('The stored snapshot of this change cannot be read.');
      return { ok: true, plan: { kind: 'delete-comment', commentId } };
    }

    default:
      return notReversible('This kind of change cannot be undone from Clearance.');
  }
}

/** The part of the issue a revert would touch, as it is right now. */
export type CurrentState =
  | { kind: 'field'; value: Json }
  | { kind: 'labels'; labels: readonly string[] }
  | { kind: 'comment'; exists: boolean };

export type RevertCheck = { ok: true } | { ok: false; code: 'REVERT_CONFLICT'; expected: Json; current: Json };

const conflict = (expected: Json, current: Json): RevertCheck => ({ ok: false, code: 'REVERT_CONFLICT', expected, current });

export function checkRevert(plan: RevertPlan, current: CurrentState): RevertCheck {
  switch (plan.kind) {
    case 'set-field':
      if (current.kind !== 'field') return conflict(plan.expected, null);
      return canonicalJson(current.value) === canonicalJson(plan.expected) ? { ok: true } : conflict(plan.expected, current.value);
    case 'remove-label':
      if (current.kind !== 'labels') return conflict(plan.label, null);
      // Other labels may have come and gone; only the one the agent added matters.
      return current.labels.includes(plan.label) ? { ok: true } : conflict(plan.label, [...current.labels]);
    case 'delete-comment':
      if (current.kind !== 'comment') return conflict(plan.commentId, null);
      return current.exists ? { ok: true } : conflict(plan.commentId, null);
  }
}
