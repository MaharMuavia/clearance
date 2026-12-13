import { z } from 'zod';
import { parseRule } from '../domain/policy/model';
import type { Rule } from '../domain/policy/model';
import { isDuplicateKey } from './sql';
import type { SqlParam, SqlPort } from './sql';

/**
 * Stored policy rules. A row that no longer parses as a rule makes `list` fail instead of
 * being skipped: silently dropping a rule could turn a refusal into an approval.
 */

export class PolicyStoreError extends Error {
  constructor(ruleId: string, problem: string) {
    super(`Stored rule ${ruleId} is not valid: ${problem}`);
    this.name = 'PolicyStoreError';
  }
}

export interface StoredRule {
  rule: Rule;
  updatedAt: number;
  updatedBy: string;
  lastMatchedAt: number | null;
}

export interface PolicyRepo {
  /** Every rule, in evaluation order. */
  list(): Promise<StoredRule[]>;
  count(): Promise<number>;
  /** Resolves to false when a rule with this id already exists. */
  insert(rule: Rule, by: string, now: number): Promise<boolean>;
  /** Resolves to false when no rule has this id. */
  update(rule: Rule, by: string, now: number): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  touchMatched(id: string, now: number): Promise<void>;
}

const bigint = z.union([z.number(), z.string().regex(/^\d+$/)]).transform(Number);

const rowSchema = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.union([z.number(), z.boolean()]).transform((value) => value === true || value === 1),
  priority: z.number(),
  effect: z.string(),
  reason: z.string(),
  match_json: z.string(),
  rate_cap_max: z.number().nullable(),
  rate_cap_window_minutes: z.number().nullable(),
  updated_at: bigint,
  updated_by: z.string(),
  last_matched_at: bigint.nullable(),
});

function decode(row: unknown): StoredRule {
  const parsed = rowSchema.safeParse(row);
  const id = typeof (row as { id?: unknown } | null)?.id === 'string' ? (row as { id: string }).id : '(unknown)';
  if (!parsed.success) throw new PolicyStoreError(id, 'unexpected row shape');
  const r = parsed.data;
  let match: unknown;
  try {
    match = JSON.parse(r.match_json);
  } catch {
    throw new PolicyStoreError(id, 'match is not JSON');
  }
  const rule = parseRule({
    id: r.id,
    name: r.name,
    enabled: r.enabled,
    priority: r.priority,
    effect: r.effect,
    reason: r.reason,
    match,
    rateCap:
      r.rate_cap_max === null || r.rate_cap_window_minutes === null
        ? null
        : { max: r.rate_cap_max, windowMinutes: r.rate_cap_window_minutes },
  });
  if (!rule.ok) throw new PolicyStoreError(id, rule.error);
  return { rule: rule.rule, updatedAt: r.updated_at, updatedBy: r.updated_by, lastMatchedAt: r.last_matched_at };
}

const SELECT = `SELECT id, name, enabled, priority, effect, reason, match_json, rate_cap_max,
  rate_cap_window_minutes, updated_at, updated_by, last_matched_at FROM policies`;

const fields = (rule: Rule): SqlParam[] => [
  rule.name,
  rule.enabled ? 1 : 0,
  rule.priority,
  rule.effect,
  rule.reason,
  JSON.stringify(rule.match),
  rule.rateCap?.max ?? null,
  rule.rateCap?.windowMinutes ?? null,
];

export function policyRepo(db: SqlPort): PolicyRepo {
  return {
    async list() {
      const rows = await db.select(`${SELECT} ORDER BY priority ASC, id ASC`);
      return rows.map(decode);
    },

    async count() {
      const rows = await db.select('SELECT COUNT(*) AS n FROM policies');
      const n = Number((rows[0] as { n?: unknown } | undefined)?.n);
      return Number.isSafeInteger(n) ? n : 0;
    },

    async insert(rule, by, now) {
      try {
        await db.run(
          `INSERT INTO policies (id, name, enabled, priority, effect, reason, match_json, rate_cap_max,
            rate_cap_window_minutes, created_at, updated_at, updated_by, last_matched_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          [rule.id, ...fields(rule), now, now, by],
        );
        return true;
      } catch (error) {
        if (isDuplicateKey(error)) return false;
        throw error;
      }
    },

    async update(rule, by, now) {
      const changed = await db.run(
        `UPDATE policies SET name = ?, enabled = ?, priority = ?, effect = ?, reason = ?, match_json = ?,
          rate_cap_max = ?, rate_cap_window_minutes = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
        [...fields(rule), now, by, rule.id],
      );
      return changed > 0;
    },

    async remove(id) {
      return (await db.run('DELETE FROM policies WHERE id = ?', [id])) > 0;
    },

    async touchMatched(id, now) {
      await db.run('UPDATE policies SET last_matched_at = ? WHERE id = ?', [now, id]);
    },
  };
}
