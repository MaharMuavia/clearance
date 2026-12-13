import { randomUUID } from 'node:crypto';
import { chainCheckRepo } from '../db/chain-check-repo';
import { ledgerRepo } from '../db/ledger-repo';
import { describeSqlError, forgeSql } from '../db/sql';
import type { SqlPort } from '../db/sql';
import type { VerifyResult } from '../domain/ledger/verify';
import { SYSTEM_ACTOR } from './bootstrap';

/**
 * Walks the whole ledger chain and records the outcome. A passing run is also the day's
 * checkpoint: the head it saw is stored with the check.
 */
export async function verifyAndRecord(db: SqlPort, by: string, now: number): Promise<VerifyResult> {
  const result = await ledgerRepo(db).verify();
  await chainCheckRepo(db).record(randomUUID(), result, by, now);
  return result;
}

/** Handler for the daily trigger. */
export async function dailyCheckHandler(): Promise<void> {
  try {
    const result = await verifyAndRecord(forgeSql, SYSTEM_ACTOR, Date.now());
    const summary = result.ok
      ? { ok: true, checked: result.checked, headSeq: result.head?.seq ?? null }
      : { ok: false, checked: result.checked, breakSeq: result.break.seq, reason: result.break.reason };
    const line = JSON.stringify({ job: 'daily-check', ...summary });
    if (result.ok) console.info(line);
    else console.error(line);
  } catch (error) {
    console.error(JSON.stringify({ job: 'daily-check', status: 'error', error: describeSqlError(error) }));
    throw error;
  }
}
