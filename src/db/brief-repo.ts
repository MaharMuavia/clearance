import { z } from 'zod';
import type { Brief } from '../domain/board/brief';
import type { SqlPort } from './sql';

/**
 * The review board's brief for one held request, and where its review stands. One row per
 * request. A brief holds quotes from the issue, so it is content, like a snapshot, and never
 * goes to the ledger or the log.
 */

export const BRIEF_STATES = ['queued', 'running', 'complete', 'partial', 'unavailable'] as const;
export type BriefState = (typeof BRIEF_STATES)[number];

export interface StoredBrief {
  requestId: string;
  status: BriefState;
  /** Null until the board has finished. */
  brief: Brief | null;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  createdAt: number;
  updatedAt: number;
}

export interface BriefRepo {
  /** Starts, or restarts, the review of a request: the row is set to queued and emptied. */
  queue(requestId: string, now: number): Promise<void>;
  /** queued -> running. Resolves to true for exactly one caller, so a review runs once. */
  claim(requestId: string, now: number): Promise<boolean>;
  save(requestId: string, brief: Brief, now: number): Promise<void>;
  get(requestId: string): Promise<StoredBrief | null>;
  /** Tokens used by every review so far, per model. Reviews that called no model are left out. */
  usage(): Promise<BriefUsage[]>;
}

export interface BriefUsage {
  model: string;
  briefs: number;
  inputTokens: number;
  outputTokens: number;
}

const bigint = z.union([z.number(), z.string().regex(/^\d+$/)]).transform(Number);

const rowSchema = z.object({
  request_id: z.string(),
  status: z.enum(BRIEF_STATES),
  brief_json: z.string(),
  model: z.string().nullable(),
  input_tokens: bigint,
  output_tokens: bigint,
  created_at: bigint,
  updated_at: bigint,
});

/** The stored JSON is our own, written by save(); only its outline is checked on the way back. */
const briefOutline = z.looseObject({ version: z.literal(1), status: z.enum(['complete', 'partial', 'unavailable']) });

function decode(row: unknown): StoredBrief {
  const parsed = rowSchema.safeParse(row);
  if (!parsed.success) throw new TypeError('a stored brief is unreadable');
  const r = parsed.data;
  let brief: Brief | null = null;
  try {
    const outline = briefOutline.safeParse(JSON.parse(r.brief_json));
    if (outline.success) brief = outline.data as unknown as Brief;
  } catch {
    // An empty or damaged body reads as "no brief yet".
  }
  return {
    requestId: r.request_id,
    status: r.status,
    brief,
    model: r.model,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const whole = z.union([z.number(), z.string().regex(/^\d+(\.0+)?$/)]).transform(Number);
const usageSchema = z
  .object({ model: z.string(), briefs: whole, input_tokens: whole, output_tokens: whole })
  .transform((r): BriefUsage => ({ model: r.model, briefs: r.briefs, inputTokens: r.input_tokens, outputTokens: r.output_tokens }));

const COLUMNS = 'request_id, status, brief_json, model, input_tokens, output_tokens, created_at, updated_at';

export function briefRepo(db: SqlPort): BriefRepo {
  return {
    async queue(requestId, now) {
      await db.run(
        `INSERT INTO briefs (${COLUMNS}) VALUES (?, 'queued', '{}', NULL, 0, 0, ?, ?)
         ON DUPLICATE KEY UPDATE status = 'queued', brief_json = '{}', model = NULL, input_tokens = 0, output_tokens = 0, updated_at = ?`,
        [requestId, now, now, now],
      );
    },

    async claim(requestId, now) {
      const changed = await db.run("UPDATE briefs SET status = 'running', updated_at = ? WHERE request_id = ? AND status = 'queued'", [
        now,
        requestId,
      ]);
      return changed === 1;
    },

    async save(requestId, brief, now) {
      await db.run('UPDATE briefs SET status = ?, brief_json = ?, model = ?, input_tokens = ?, output_tokens = ?, updated_at = ? WHERE request_id = ?', [
        brief.status,
        JSON.stringify(brief),
        brief.model,
        brief.usage.inputTokens,
        brief.usage.outputTokens,
        now,
        requestId,
      ]);
    },

    async get(requestId) {
      const rows = await db.select(`SELECT ${COLUMNS} FROM briefs WHERE request_id = ? LIMIT 1`, [requestId]);
      return rows[0] === undefined ? null : decode(rows[0]);
    },

    async usage() {
      const rows = await db.select(
        `SELECT model, COUNT(*) AS briefs, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens
         FROM briefs WHERE model IS NOT NULL AND (input_tokens > 0 OR output_tokens > 0) GROUP BY model`,
      );
      return rows.map((row) => {
        const parsed = usageSchema.safeParse(row);
        if (!parsed.success) throw new TypeError('a usage total is unreadable');
        return parsed.data;
      });
    },
  };
}
