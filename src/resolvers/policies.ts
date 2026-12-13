import { z } from 'zod';
import type { StoredRule } from '../db/policy-repo';
import type { LedgerBody } from '../domain/ledger/chain';
import { parseRule } from '../domain/policy/model';
import type { Effect, Rule } from '../domain/policy/model';
import type { Caller, PipelineDeps } from '../pipeline/deps';
import { UNIDENTIFIED, adminOnly, namesFor, refuse } from './views';
import type { Refusal } from './views';

/**
 * The rule editor. Jira admins only. Every change is written to the ledger before it is
 * stored, so a rule can never change without a record of who changed it.
 */

export type PolicyList =
  | { ok: true; rules: StoredRule[]; /** What happens to a call no rule matches. */ defaultEffect: Effect; people: Record<string, string> }
  | Refusal;

export async function listPolicies(deps: PipelineDeps, caller: Caller | null): Promise<PolicyList> {
  const refused = await adminOnly(deps, caller);
  if (refused !== null) return refused;
  const [rules, settings] = await Promise.all([deps.policies.list(), deps.settings.load()]);
  return { ok: true, rules, defaultEffect: settings.defaultEffect, people: await namesFor(deps, rules.map((stored) => stored.updatedBy)) };
}

type Action = 'create' | 'update' | 'delete';

/** The facts of a rule change that are kept forever: its settings, never issue content. */
function change(by: string, now: number, action: Action, rule: Rule): LedgerBody {
  return {
    ts: now,
    event: 'policy-change',
    actor: by,
    approver: null,
    agentLabel: null,
    tool: null,
    target: { project: null, issue: null },
    decision: null,
    enforced: true,
    ruleId: rule.id,
    requestId: null,
    payloadHash: null,
    refSeq: null,
    detail: { action, name: rule.name, effect: rule.effect, enabled: rule.enabled, priority: rule.priority },
  };
}

const saveSchema = z.object({ rule: z.record(z.string(), z.unknown()) }).strict();

export type SaveResult = { ok: true; code: 'CREATED' | 'UPDATED'; rule: Rule; ledger: number } | Refusal;

/** Creates a rule when it has no id, and replaces the stored rule with that id when it has one. */
export async function savePolicy(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<SaveResult> {
  const refused = await adminOnly(deps, caller);
  if (refused !== null || caller === null) return refused ?? UNIDENTIFIED;
  const input = saveSchema.safeParse(payload);
  if (!input.success) return refuse('INVALID_INPUT', 'A rule is required.');

  const given = input.data.rule.id;
  const isNew = typeof given !== 'string' || given.trim() === '';
  const parsed = parseRule({ ...input.data.rule, id: isNew ? deps.newId() : given });
  if (!parsed.ok) return refuse('INVALID_INPUT', `This rule cannot be saved. ${parsed.error}`);
  const rule = parsed.rule;
  const now = deps.now();

  if (!isNew && !(await deps.policies.list()).some((stored) => stored.rule.id === rule.id)) {
    return refuse('NOT_FOUND', 'There is no rule with that id. It may have been deleted.');
  }
  const { entry } = await deps.ledger.append(change(caller.accountId, now, isNew ? 'create' : 'update', rule));
  const stored = isNew ? await deps.policies.insert(rule, caller.accountId, now) : await deps.policies.update(rule, caller.accountId, now);
  if (!stored) return refuse('ERROR', `The change was recorded as ledger entry ${entry.seq} but the rule could not be stored. Load the rules again.`);
  return { ok: true, code: isNew ? 'CREATED' : 'UPDATED', rule, ledger: entry.seq };
}

const deleteSchema = z.object({ id: z.string().trim().min(1).max(64) }).strict();

export type DeleteResult = { ok: true; code: 'DELETED'; ledger: number } | Refusal;

export async function deletePolicy(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<DeleteResult> {
  const refused = await adminOnly(deps, caller);
  if (refused !== null || caller === null) return refused ?? UNIDENTIFIED;
  const input = deleteSchema.safeParse(payload);
  if (!input.success) return refuse('INVALID_INPUT', 'A rule id is required.');

  const existing = (await deps.policies.list()).find((stored) => stored.rule.id === input.data.id);
  if (existing === undefined) return refuse('NOT_FOUND', 'There is no rule with that id. It may already have been deleted.');
  const { entry } = await deps.ledger.append(change(caller.accountId, deps.now(), 'delete', existing.rule));
  await deps.policies.remove(existing.rule.id);
  return { ok: true, code: 'DELETED', ledger: entry.seq };
}
