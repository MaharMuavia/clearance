import { z } from 'zod';
import { SIGNALS } from '../signals';

/**
 * A policy is an ordered list of rules. The lowest `priority` number is evaluated first and
 * the first rule whose `match` fits the call decides it. When nothing matches, the site's
 * default effect applies.
 */

export const EFFECTS = ['allow', 'hold', 'refuse'] as const;
export type Effect = (typeof EFFECTS)[number];

const nameList = z.array(z.string().trim().min(1).max(120)).max(50);

export const matchSchema = z.object({
  /** "*" or an empty list means "any". */
  tools: nameList.default(['*']),
  projects: nameList.default(['*']),
  issueTypes: nameList.default(['*']),
  /** Matches when the caller belongs to any listed group. */
  actorGroups: nameList.default(['*']),
  /** For transitions: the name of the status the issue would move to. */
  targetStatuses: nameList.default([]),
  /** For transitions: the category key of that status (new, indeterminate, done). */
  targetStatusCategories: nameList.default([]),
  /** For field updates: the field being changed. */
  fields: nameList.default([]),
  /** Matches when any listed signal fired. Empty means "ignore signals". */
  signals: z.array(z.enum(SIGNALS)).max(SIGNALS.length).default([]),
});

export const rateCapSchema = z.object({
  max: z.number().int().min(1).max(100_000),
  windowMinutes: z.number().int().min(1).max(10_080),
});

export const ruleSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(120),
  enabled: z.boolean(),
  priority: z.number().int().min(0).max(1_000_000),
  match: matchSchema,
  effect: z.enum(EFFECTS),
  reason: z.string().trim().min(1).max(500),
  rateCap: rateCapSchema.nullable().default(null),
});

export type RuleMatch = z.infer<typeof matchSchema>;
export type RateCap = z.infer<typeof rateCapSchema>;
export type Rule = z.infer<typeof ruleSchema>;

export type ParsedRule = { ok: true; rule: Rule } | { ok: false; error: string };

export function parseRule(value: unknown): ParsedRule {
  const parsed = ruleSchema.safeParse(value);
  if (parsed.success) return { ok: true, rule: parsed.data };
  const issue = parsed.error.issues[0];
  const path = issue === undefined ? '' : issue.path.join('.');
  const message = issue === undefined ? 'Invalid rule' : issue.message;
  return { ok: false, error: path === '' ? message : `${path}: ${message}` };
}
