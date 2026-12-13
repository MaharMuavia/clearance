import { z } from 'zod';
import type { Json } from '../domain/ledger/canonical';
import type { SqlPort } from './sql';

/**
 * Before and after values of the fields an executed write touched, kept so the write can be
 * reverted. Snapshots hold issue content and are purged after the retention period; the
 * ledger entry they belong to stays.
 */

export interface Snapshot {
  id: string;
  /** The seq of the ledger entry that recorded the execution. */
  ledgerSeq: number;
  requestId: string | null;
  tool: string;
  issueKey: string;
  before: { [key: string]: Json };
  after: { [key: string]: Json };
  createdAt: number;
  /** The seq of the revert entry, once this write has been reverted. */
  revertedSeq: number | null;
}

export interface SnapshotRepo {
  insert(snapshot: Snapshot): Promise<void>;
  getByLedgerSeq(ledgerSeq: number): Promise<Snapshot | null>;
  /** Marks the snapshot as reverted. Resolves to true for exactly one caller. */
  markReverted(id: string, revertedSeq: number): Promise<boolean>;
  /** Deletes snapshots created before `ts`. Resolves to how many were deleted. */
  purgeBefore(ts: number): Promise<number>;
}

const bigint = z.union([z.number(), z.string().regex(/^\d+$/)]).transform(Number);
const jsonObject = z.string().transform((value, ctx) => {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as { [key: string]: Json };
  } catch {
    // Reported below.
  }
  ctx.addIssue({ code: 'custom', message: 'not a JSON object' });
  return z.NEVER;
});

const rowSchema = z
  .object({
    id: z.string(),
    ledger_seq: bigint,
    request_id: z.string().nullable(),
    tool: z.string(),
    issue_key: z.string(),
    before_json: jsonObject,
    after_json: jsonObject,
    created_at: bigint,
    reverted_seq: bigint.nullable(),
  })
  .transform(
    (r): Snapshot => ({
      id: r.id,
      ledgerSeq: r.ledger_seq,
      requestId: r.request_id,
      tool: r.tool,
      issueKey: r.issue_key,
      before: r.before_json,
      after: r.after_json,
      createdAt: r.created_at,
      revertedSeq: r.reverted_seq,
    }),
  );

const COLUMNS = 'id, ledger_seq, request_id, tool, issue_key, before_json, after_json, created_at, reverted_seq';

export function snapshotRepo(db: SqlPort): SnapshotRepo {
  return {
    async insert(s) {
      await db.run(`INSERT INTO snapshots (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        s.id,
        s.ledgerSeq,
        s.requestId,
        s.tool,
        s.issueKey,
        JSON.stringify(s.before),
        JSON.stringify(s.after),
        s.createdAt,
        s.revertedSeq,
      ]);
    },

    async getByLedgerSeq(ledgerSeq) {
      const rows = await db.select(`SELECT ${COLUMNS} FROM snapshots WHERE ledger_seq = ? LIMIT 1`, [ledgerSeq]);
      if (rows[0] === undefined) return null;
      const parsed = rowSchema.safeParse(rows[0]);
      if (!parsed.success) throw new TypeError('a stored snapshot is unreadable');
      return parsed.data;
    },

    async markReverted(id, revertedSeq) {
      const changed = await db.run('UPDATE snapshots SET reverted_seq = ? WHERE id = ? AND reverted_seq IS NULL', [
        revertedSeq,
        id,
      ]);
      return changed === 1;
    },

    purgeBefore(ts) {
      return db.run('DELETE FROM snapshots WHERE created_at < ?', [ts]);
    },
  };
}
