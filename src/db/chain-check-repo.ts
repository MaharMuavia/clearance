import { z } from 'zod';
import { parseCheckpoint } from '../domain/ledger/checkpoint';
import type { Checkpoint } from '../domain/ledger/checkpoint';
import type { VerifyResult } from '../domain/ledger/verify';
import type { SqlPort } from './sql';

/**
 * A history of chain verifications and of the checkpoints taken after them. A checkpoint
 * stored here shows when the chain was last known good; only a checkpoint kept outside the
 * app can prove the chain was not rewritten as a whole (see domain/ledger/checkpoint.ts).
 */

export interface ChainCheck {
  id: string;
  ts: number;
  ok: boolean;
  checked: number;
  headSeq: number | null;
  headHash: string | null;
  breakSeq: number | null;
  breakReason: string | null;
  triggeredBy: string;
}

export interface ChainCheckRepo {
  /** Records the outcome of a verification. `by` is an account id, or "system" for the daily job. */
  record(id: string, result: VerifyResult, by: string, now: number): Promise<void>;
  latest(): Promise<ChainCheck | null>;
  /** The head of the chain at the most recent verification that passed. */
  latestCheckpoint(): Promise<Checkpoint | null>;
}

const bigint = z.union([z.number(), z.string().regex(/^\d+$/)]).transform(Number);
const rowSchema = z
  .object({
    id: z.string(),
    ts: bigint,
    ok: z.union([z.number(), z.boolean()]).transform((value) => value === true || value === 1),
    checked: bigint,
    head_seq: bigint.nullable(),
    head_hash: z.string().nullable(),
    break_seq: bigint.nullable(),
    break_reason: z.string().nullable(),
    triggered_by: z.string(),
  })
  .transform(
    (r): ChainCheck => ({
      id: r.id,
      ts: r.ts,
      ok: r.ok,
      checked: r.checked,
      headSeq: r.head_seq,
      headHash: r.head_hash,
      breakSeq: r.break_seq,
      breakReason: r.break_reason,
      triggeredBy: r.triggered_by,
    }),
  );

const COLUMNS = 'id, ts, ok, checked, head_seq, head_hash, break_seq, break_reason, triggered_by';

function decode(row: unknown): ChainCheck {
  const parsed = rowSchema.safeParse(row);
  if (!parsed.success) throw new TypeError('a stored chain check is unreadable');
  return parsed.data;
}

export function chainCheckRepo(db: SqlPort): ChainCheckRepo {
  return {
    async record(id, result, by, now) {
      await db.run(
        `INSERT INTO chain_checks (id, ts, kind, ok, checked, head_seq, head_hash, break_seq, break_reason, triggered_by)
         VALUES (?, ?, 'verify', ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          now,
          result.ok ? 1 : 0,
          result.checked,
          result.ok ? (result.head?.seq ?? null) : null,
          result.ok ? (result.head?.hash ?? null) : null,
          result.ok ? null : result.break.seq,
          result.ok ? null : result.break.reason,
          by,
        ],
      );
    },

    async latest() {
      const rows = await db.select(`SELECT ${COLUMNS} FROM chain_checks WHERE kind = 'verify' ORDER BY ts DESC LIMIT 1`);
      return rows[0] === undefined ? null : decode(rows[0]);
    },

    async latestCheckpoint() {
      const rows = await db.select(
        `SELECT ${COLUMNS} FROM chain_checks WHERE kind = 'verify' AND ok = 1 AND head_seq IS NOT NULL ORDER BY ts DESC LIMIT 1`,
      );
      if (rows[0] === undefined) return null;
      const check = decode(rows[0]);
      return parseCheckpoint({ seq: check.headSeq, hash: check.headHash, ts: check.ts });
    },
  };
}
