import { describe, expect, it } from 'vitest';
import { LEDGER_COLUMNS } from '../src/db/ledger-row';
import { MIGRATIONS, NEWEST_TABLE, ledgerTableDdl } from '../src/db/schema';
import { isDuplicateKey, limitClause } from '../src/db/sql';

describe('migrations', () => {
  it('have unique names in ascending order', () => {
    const names = MIGRATIONS.map((migration) => migration.name);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual(names);
  });

  it('are single idempotent statements', () => {
    for (const { name, statement } of MIGRATIONS) {
      expect(statement, name).toMatch(/^CREATE TABLE IF NOT EXISTS /);
      expect(statement, name).not.toContain(';');
    }
  });

  it('stay well under the DDL rate limit of 25 statements a minute on a first run', () => {
    expect(MIGRATIONS.length).toBeLessThanOrEqual(10);
  });

  it('use no foreign keys and no auto-increment', () => {
    for (const { name, statement } of MIGRATIONS) {
      expect(statement.toUpperCase(), name).not.toMatch(/FOREIGN KEY|REFERENCES|AUTO_INCREMENT/);
    }
  });

  it('give the ledger table exactly the columns the row codec writes', () => {
    const ddl = ledgerTableDdl('ledger');
    const declared = [...ddl.matchAll(/^\s+([a-z_]+) [A-Z]/gm)].map((match) => match[1]);
    expect(declared).toEqual([...LEDGER_COLUMNS]);
  });

  it('only builds the ledger definition for a plain table name', () => {
    expect(ledgerTableDdl('ledger_selftest')).toContain('CREATE TABLE IF NOT EXISTS ledger_selftest (');
    for (const bad of ['', 'Ledger', 'ledger; DROP TABLE policies', 'a b', '1abc', 'x'.repeat(60)]) {
      expect(() => ledgerTableDdl(bad)).toThrow(RangeError);
    }
  });
});

describe('limitClause', () => {
  it('writes a bounded integer limit', () => {
    expect(limitClause(10, 500)).toBe('LIMIT 10');
    expect(limitClause(9999, 500)).toBe('LIMIT 500');
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects %s', (value) => {
    expect(() => limitClause(value, 500)).toThrow(RangeError);
  });
});

describe('isDuplicateKey', () => {
  it('recognises the database wording for an existing key, wherever the platform puts it', () => {
    expect(isDuplicateKey({ code: 'SQL_EXECUTION_ERROR', message: "Duplicate entry '1' for key 'ledger.PRIMARY'" })).toBe(true);
    expect(isDuplicateKey({ code: 'SQL_EXECUTION_ERROR', message: 'Query failed', context: { debug: 'Error 1062: duplicate entry' } })).toBe(true);
    expect(isDuplicateKey({ message: 'failed', suggestion: 'Duplicate entry for key PRIMARY' })).toBe(true);
  });

  it('does not mistake other failures for a duplicate', () => {
    expect(isDuplicateKey({ code: 'QUERY_TIMED_OUT', message: 'The query took too long' })).toBe(false);
    expect(isDuplicateKey({ code: 'SQL_EXECUTION_ERROR', message: "Table 'ledger' doesn't exist" })).toBe(false);
    expect(isDuplicateKey(new Error('network'))).toBe(false);
    expect(isDuplicateKey(null)).toBe(false);
    expect(isDuplicateKey('Duplicate entry')).toBe(false);
  });
});

describe('the table the schema guard reads', () => {
  it('is the one the newest migration creates', () => {
    expect(MIGRATIONS.at(-1)?.statement).toContain(`CREATE TABLE IF NOT EXISTS ${NEWEST_TABLE} (`);
  });
});
