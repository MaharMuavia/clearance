import { appendEntry } from '../domain/ledger/append';
import type { LedgerStore } from '../domain/ledger/append';
import type { ChainHead, Decision, LedgerBody, LedgerEvent, StoredEntry } from '../domain/ledger/chain';
import { createChainVerifier } from '../domain/ledger/verify';
import type { VerifyResult } from '../domain/ledger/verify';
import { LEDGER_COLUMNS, decodeLedgerRow, encodeLedgerEntry } from './ledger-row';
import { isDuplicateKey, limitClause } from './sql';
import type { SqlParam, SqlPort } from './sql';

/**
 * The ledger table. This repository can read and append; it has no way to change or remove
 * an entry, in any environment.
 */

export interface LedgerFilter {
  project?: string;
  actor?: string;
  tool?: string;
  decision?: Decision;
  event?: LedgerEvent;
  requestId?: string;
  /** Entries at or after this time (epoch ms). */
  since?: number;
  /** Entries with a seq below this one, for paging backwards. */
  beforeSeq?: number;
}

export interface LedgerRepo extends LedgerStore {
  append(body: LedgerBody): Promise<{ entry: StoredEntry; attempts: number }>;
  /** Entries after `afterSeq`, oldest first. */
  page(afterSeq: number, limit: number): Promise<StoredEntry[]>;
  hashAt(seq: number): Promise<string | null>;
  /** One entry by its seq. */
  get(seq: number): Promise<StoredEntry | null>;
  verify(): Promise<VerifyResult>;
  /** Newest first. */
  query(filter: LedgerFilter, limit: number): Promise<StoredEntry[]>;
  /** How many cleared or held decisions this actor already has for this tool since `since`. */
  countDecisionsSince(actor: string, tool: string, since: number): Promise<number>;
}

const VERIFY_PAGE = 200;
const MAX_PAGE = 500;
const TABLE_NAME = /^[a-z][a-z0-9_]{0,40}$/;

const count = (rows: unknown[]): number => {
  const first = rows[0];
  if (typeof first !== 'object' || first === null) return 0;
  const n = Number((first as { n?: unknown }).n);
  return Number.isSafeInteger(n) ? n : 0;
};

export function ledgerRepo(db: SqlPort, table = 'ledger'): LedgerRepo {
  if (!TABLE_NAME.test(table)) throw new RangeError('invalid table name');
  const columns = LEDGER_COLUMNS.join(', ');
  const placeholders = LEDGER_COLUMNS.map(() => '?').join(', ');

  const repo: LedgerRepo = {
    async head(): Promise<ChainHead | null> {
      const rows = await db.select(`SELECT seq, hash FROM ${table} ORDER BY seq DESC LIMIT 1`);
      const row = rows[0] as { seq?: unknown; hash?: unknown } | undefined;
      if (row === undefined) return null;
      const seq = Number(row.seq);
      if (!Number.isSafeInteger(seq) || typeof row.hash !== 'string') throw new TypeError('ledger head is unreadable');
      return { seq, hash: row.hash };
    },

    async insert(entry) {
      try {
        await db.run(`INSERT INTO ${table} (${columns}) VALUES (${placeholders})`, encodeLedgerEntry(entry));
        return true;
      } catch (error) {
        if (isDuplicateKey(error)) return false;
        throw error;
      }
    },

    append(body) {
      return appendEntry(repo, body);
    },

    async page(afterSeq, limit) {
      const rows = await db.select(
        `SELECT ${columns} FROM ${table} WHERE seq > ? ORDER BY seq ASC ${limitClause(limit, MAX_PAGE)}`,
        [afterSeq],
      );
      return rows.map(decodeLedgerRow);
    },

    async get(seq) {
      const rows = await db.select(`SELECT ${columns} FROM ${table} WHERE seq = ?`, [seq]);
      return rows[0] === undefined ? null : decodeLedgerRow(rows[0]);
    },

    async hashAt(seq) {
      const rows = await db.select(`SELECT hash FROM ${table} WHERE seq = ?`, [seq]);
      const row = rows[0] as { hash?: unknown } | undefined;
      return typeof row?.hash === 'string' ? row.hash : null;
    },

    async verify() {
      const verifier = createChainVerifier();
      let after = 0;
      for (;;) {
        const entries = await repo.page(after, VERIFY_PAGE);
        if (entries.length === 0 || verifier.feed(entries) !== null) break;
        after = entries[entries.length - 1]?.seq ?? after;
        if (entries.length < VERIFY_PAGE) break;
      }
      return verifier.result();
    },

    async query(filter, limit) {
      const where: string[] = [];
      const params: SqlParam[] = [];
      const add = (clause: string, value: SqlParam | undefined): void => {
        if (value === undefined) return;
        where.push(clause);
        params.push(value);
      };
      add('target_project = ?', filter.project);
      add('actor = ?', filter.actor);
      add('tool = ?', filter.tool);
      add('decision = ?', filter.decision);
      add('event = ?', filter.event);
      add('request_id = ?', filter.requestId);
      add('ts >= ?', filter.since);
      add('seq < ?', filter.beforeSeq);
      const rows = await db.select(
        `SELECT ${columns} FROM ${table}${where.length > 0 ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY seq DESC ${limitClause(limit, MAX_PAGE)}`,
        params,
      );
      return rows.map(decodeLedgerRow);
    },

    async countDecisionsSince(actor, tool, since) {
      const rows = await db.select(
        `SELECT COUNT(*) AS n FROM ${table} WHERE actor = ? AND ts >= ? AND tool = ? AND event = 'decision' AND decision IN ('cleared', 'held')`,
        [actor, since, tool],
      );
      return count(rows);
    },
  };
  return repo;
}
