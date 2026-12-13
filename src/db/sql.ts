import { sql } from '@forge/sql';
import type { UpdateQueryResponse } from '@forge/sql';

/**
 * The only door to Forge SQL. Repositories depend on this small port, not on the SDK.
 *
 * Forge SQL has no transactions (see docs/VERIFIED.md item 6): every statement stands alone.
 * Values are always bound as parameters; nothing from a caller is ever concatenated into SQL.
 */

export type SqlParam = string | number | null;

export interface SqlPort {
  select(query: string, params?: readonly SqlParam[]): Promise<unknown[]>;
  /** INSERT, UPDATE or DELETE. Resolves to the number of rows changed. */
  run(query: string, params?: readonly SqlParam[]): Promise<number>;
  ddl(query: string): Promise<void>;
}

export const forgeSql: SqlPort = {
  async select(query, params = []) {
    const result = await sql
      .prepare<unknown>(query)
      .bindParams(...params)
      .execute();
    return Array.isArray(result.rows) ? result.rows : [];
  },
  async run(query, params = []) {
    const result = await sql
      .prepare<UpdateQueryResponse>(query)
      .bindParams(...params)
      .execute();
    const affected: unknown = (result.rows as { affectedRows?: unknown }).affectedRows;
    return typeof affected === 'number' ? affected : 0;
  },
  async ddl(query) {
    await sql.executeDDL(query);
  },
};

/** What can safely be logged about a failed statement: codes and the message, never parameters. */
export function describeSqlError(error: unknown): { name: string; code: string | null; message: string } {
  if (typeof error !== 'object' || error === null) return { name: 'unknown', code: null, message: String(error) };
  const e = error as { name?: unknown; code?: unknown; message?: unknown };
  return {
    name: typeof e.name === 'string' ? e.name : 'Error',
    code: typeof e.code === 'string' ? e.code : null,
    message: typeof e.message === 'string' ? e.message.slice(0, 300) : '',
  };
}

/**
 * True when an INSERT failed because the key already exists (MySQL error 1062).
 * Forge SQL has no dedicated code for it, so the server's own wording is matched, wherever
 * the platform puts it on the error.
 */
export function isDuplicateKey(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { message?: unknown; context?: unknown; suggestion?: unknown };
  let haystack = typeof e.message === 'string' ? e.message : '';
  if (typeof e.suggestion === 'string') haystack += ` ${e.suggestion}`;
  if (e.context !== undefined) {
    try {
      haystack += ` ${JSON.stringify(e.context)}`;
    } catch {
      // A context that cannot be serialised carries nothing we can match on.
    }
  }
  return /duplicate entry|\b1062\b/i.test(haystack);
}

/** LIMIT and OFFSET are written into the statement, so they must be plain bounded integers. */
export function limitClause(limit: number, max: number): string {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('limit must be a positive integer');
  return `LIMIT ${Math.min(limit, max)}`;
}
