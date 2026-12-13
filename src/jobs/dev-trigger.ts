import { getAppContext } from '@forge/api';
import { z } from 'zod';
import { ledgerRepo } from '../db/ledger-repo';
import { settingsStore } from '../db/settings-store';
import { describeSqlError, forgeSql } from '../db/sql';
import type { Json } from '../domain/ledger/canonical';
import { MODES } from '../domain/settings';
import { changeSettings } from '../pipeline/settings';
import { SYSTEM_ACTOR } from './bootstrap';
import { selfTestHandler } from './selftest';

/**
 * Development-only helpers behind the static web trigger. They exist because the Settings
 * and Ledger screens are not built yet; they go away with the trigger in Phase 7.
 *
 *   (no query)          run the storage self-test
 *   ?do=mode-monitor    switch the site to monitor mode (recorded in the ledger)
 *   ?do=mode-enforce    switch it back
 *   ?do=ledger          write a content-free summary of the newest ledger entries to the log
 *
 * The caller learns only passed, failed or unavailable. Everything else goes to the app log.
 * Refuses to run outside the development environment.
 */

type Output = { outputKey: 'passed' | 'failed' | 'unavailable' };

const requestSchema = z.object({ queryParameters: z.record(z.string(), z.array(z.string())).optional() });

const TAIL = 40;
/** The only detail fields that are logged: names and flags, never ids or keys. */
const LOGGED_DETAIL = ['signals', 'ok', 'cause', 'rateCapped', 'status', 'error', 'changes', 'action', 'rules'] as const;

async function logLedgerTail(): Promise<boolean> {
  const ledger = ledgerRepo(forgeSql);
  const [entries, chain] = await Promise.all([ledger.query({}, TAIL), ledger.verify()]);
  const rows = entries.map((entry) => {
    const detail: { [key: string]: Json } = {};
    for (const key of LOGGED_DETAIL) {
      const value = entry.detail[key];
      if (value !== undefined) detail[key] = value;
    }
    return {
      seq: entry.seq,
      event: entry.event,
      tool: entry.tool,
      decision: entry.decision,
      enforced: entry.enforced,
      rule: entry.ruleId,
      held: entry.requestId !== null,
      ref: entry.refSeq,
      detail,
    };
  });
  console.info(
    JSON.stringify({
      job: 'dev-ledger',
      chain: chain.ok ? { ok: true, checked: chain.checked } : { ok: false, breakSeq: chain.break.seq, reason: chain.break.reason },
      rows,
    }),
  );
  return chain.ok;
}

export async function devTriggerHandler(request: unknown): Promise<Output> {
  if (getAppContext().environmentType !== 'DEVELOPMENT') return { outputKey: 'unavailable' };
  const parsed = requestSchema.safeParse(request);
  const action = parsed.success ? parsed.data.queryParameters?.do?.[0] : undefined;
  if (action === undefined) return selfTestHandler();

  try {
    if (action === 'ledger') return { outputKey: (await logLedgerTail()) ? 'passed' : 'failed' };

    const mode = MODES.find((candidate) => action === `mode-${candidate}`);
    if (mode === undefined) return { outputKey: 'failed' };
    const result = await changeSettings(
      { settings: settingsStore, ledger: ledgerRepo(forgeSql), now: () => Date.now() },
      { mode },
      SYSTEM_ACTOR,
    );
    console.info(JSON.stringify({ job: 'dev-mode', mode, ok: result.ok, changed: result.ok ? result.changed : false }));
    return { outputKey: result.ok ? 'passed' : 'failed' };
  } catch (error) {
    console.error(JSON.stringify({ job: 'dev-trigger', action, threw: describeSqlError(error) }));
    return { outputKey: 'failed' };
  }
}
