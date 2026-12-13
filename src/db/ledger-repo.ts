import { z } from 'zod';
import { DAY_MS } from '../domain/overview';
import type { CountRow } from '../domain/overview';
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
  project?: string | undefined;
  /** Entries in any of these projects. An empty list matches nothing. */
  projects?: readonly string[] | undefined;
  issue?: string | undefined;
  actor?: string | undefined;
  tool?: string | undefined;
  decision?: Decision | undefined;
  event?: LedgerEvent | undefined;
  requestId?: string | undefined;
  /** Entries at or after this time (epoch ms). */
  since?: number | undefined;
  /** Entries before this time (epoch ms). */
  until?: number | undefined;
  /** Entries with a seq below this one, for paging backwards. */
  beforeSeq?: number | undefined;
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
  /** Decisions since `since`, counted per tool, caller, verdict and UTC day. For the overview. */
  decisionCounts(since: number): Promise<CountRow[]>;
  /** How many cleared or held decisions this actor already has for this tool since `since`. */
  countDecisionsSince(actor: string, tool: string, since: number): Promise<number>;
}

const whole = z.union([z.number(), z.string().regex(/^\d+(\.0+)?$/)]).transform(Number);
const countRowSchema = z.object({
  tool: z.string().nullable(),
  actor: z.string(),
  decision: z.string().nullable(),
  enforced: z.union([z.number(), z.boolean()]).transform((value) => value === true || value === 1),
  day: whole,
  n: whole,
});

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
      if (filter.projects !== undefined && filter.projects.length === 0) return [];
      const where: string[] = [];
      const params: SqlParam[] = [];
      const add = (clause: string, value: SqlParam | undefined): void => {
        if (value === undefined) return;
        where.push(clause);
        params.push(value);
      };
      add('target_project = ?', filter.project);
      if (filter.projects !== undefined) {
        where.push(`target_project IN (${filter.projects.map(() => '?').join(', ')})`);
        params.push(...filter.projects);
      }
      add('target_issue = ?', filter.issue);
      add('actor = ?', filter.actor);
      add('tool = ?', filter.tool);
      add('decision = ?', filter.decision);
      add('event = ?', filter.event);
      add('request_id = ?', filter.requestId);
      add('ts >= ?', filter.since);
      add('ts < ?', filter.until);
      add('seq < ?', filter.beforeSeq);
      const rows = await db.select(
        `SELECT ${columns} FROM ${table}${where.length > 0 ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY seq DESC ${limitClause(limit, MAX_PAGE)}`,
        params,
      );
      return rows.map(decodeLedgerRow);
    },

    async decisionCounts(since) {
      const day = `FLOOR(ts / ${DAY_MS})`;
      const rows = await db.select(
        `SELECT tool, actor, decision, enforced, ${day} AS day, COUNT(*) AS n FROM ${table}
         WHERE event = 'decision' AND ts >= ? GROUP BY tool, actor, decision, enforced, ${day}`,
        [since],
      );
      return rows.map((row) => {
        const parsed = countRowSchema.safeParse(row);
        if (!parsed.success) throw new TypeError('a ledger count is unreadable');
        return parsed.data;
      });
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
