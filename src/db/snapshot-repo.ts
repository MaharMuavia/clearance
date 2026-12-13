import { z } from 'zod';
import type { Json } from '../domain/ledger/canonical';
import { limitClause } from './sql';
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
  /** The snapshots of these ledger entries, for the ones that have one. At most 200 seqs. */
  listByLedgerSeqs(ledgerSeqs: readonly number[]): Promise<Snapshot[]>;
  /** Marks the snapshot as reverted. Resolves to true for exactly one caller. */
  markReverted(id: string, revertedSeq: number): Promise<boolean>;
  /** Releases a claim made by markReverted with the same seq, after the revert failed to run. */
  unmarkReverted(id: string, revertedSeq: number): Promise<boolean>;
  /** Newest first. */
  listRecent(limit: number): Promise<Snapshot[]>;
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

function decode(row: unknown): Snapshot {
  const parsed = rowSchema.safeParse(row);
  if (!parsed.success) throw new TypeError('a stored snapshot is unreadable');
  return parsed.data;
}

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
      return rows[0] === undefined ? null : decode(rows[0]);
    },

    async listByLedgerSeqs(ledgerSeqs) {
      const seqs = ledgerSeqs.filter((seq) => Number.isSafeInteger(seq)).slice(0, 200);
      if (seqs.length === 0) return [];
      const rows = await db.select(`SELECT ${COLUMNS} FROM snapshots WHERE ledger_seq IN (${seqs.map(() => '?').join(', ')})`, seqs);
      return rows.map(decode);
    },

    async listRecent(limit) {
      const rows = await db.select(`SELECT ${COLUMNS} FROM snapshots ORDER BY ledger_seq DESC ${limitClause(limit, 100)}`);
      return rows.map(decode);
    },

    async unmarkReverted(id, revertedSeq) {
      const changed = await db.run('UPDATE snapshots SET reverted_seq = NULL WHERE id = ? AND reverted_seq = ?', [id, revertedSeq]);
      return changed === 1;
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
