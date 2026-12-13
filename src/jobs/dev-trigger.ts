import { getAppContext } from '@forge/api';
import { z } from 'zod';
import { ledgerRepo } from '../db/ledger-repo';
import { settingsStore } from '../db/settings-store';
import { describeSqlError, forgeSql } from '../db/sql';
import type { Json } from '../domain/ledger/canonical';
import { MODES } from '../domain/settings';
import { listModels } from '../llm/forge-llm';
import { runHourly } from '../pipeline/expire';
import { liveDeps } from '../pipeline/live';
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
 *   ?do=set&k=F&v=V     change one setting (recorded in the ledger), e.g. k=fourEyes&v=false,
 *                       k=defaultEffect&v=allow, k=approversGroup&v=some-group (v=null clears)
 *   ?do=hourly          run the hourly job now (expire overdue holds, purge old snapshots)
 *   ?do=llm-models      log the models Forge LLMs offers and their prices (uses no tokens)
 *
 * The caller learns only passed, failed or unavailable. Everything else goes to the app log.
 * Refuses to run outside the development environment.
 */

type Output = { outputKey: 'passed' | 'failed' | 'unavailable' };

const requestSchema = z.object({ queryParameters: z.record(z.string(), z.array(z.string())).optional() });

const TAIL = 40;
/** The only detail fields that are logged: names and flags, never ids or keys. */
const LOGGED_DETAIL = ['signals', 'ok', 'cause', 'rateCapped', 'status', 'error', 'action', 'rules', 'fields', 'kind', 'field', 'revert'] as const;

/** A query-string value as the setting it stands for: true, false, null, a whole number, or text. */
function settingValue(raw: string): string | number | boolean | null {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  return /^\d{1,6}$/.test(raw) ? Number(raw) : raw;
}

async function logLedgerTail(): Promise<boolean> {
  const ledger = ledgerRepo(forgeSql);
  const [entries, chain] = await Promise.all([ledger.query({}, TAIL), ledger.verify()]);
  const rows = entries.map((entry) => {
    const detail: { [key: string]: Json } = {};
    for (const key of LOGGED_DETAIL) {
      const value = entry.detail[key];
      if (value !== undefined) detail[key] = value;
    }
    // Which settings changed, by name. The values can be group names, so they stay out of the log.
    const changes = entry.detail.changes;
    if (typeof changes === 'object' && changes !== null && !Array.isArray(changes)) detail.changed = Object.keys(changes);
    return {
      seq: entry.seq,
      event: entry.event,
      tool: entry.tool,
      decision: entry.decision,
      enforced: entry.enforced,
      rule: entry.ruleId,
      held: entry.requestId !== null,
      approved: entry.approver !== null,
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

    if (action === 'llm-models') {
      console.info(JSON.stringify({ job: 'dev-llm-models', models: await listModels() }));
      return { outputKey: 'passed' };
    }

    if (action === 'hourly') {
      const kept = await runHourly(liveDeps);
      console.info(JSON.stringify({ job: 'dev-hourly', expired: kept.expired, purged: kept.purged }));
      return { outputKey: 'passed' };
    }

    const store = { settings: settingsStore, ledger: ledgerRepo(forgeSql), now: () => Date.now() };
    const query = parsed.success ? (parsed.data.queryParameters ?? {}) : {};
    if (action === 'set') {
      const field = query.k?.[0];
      const raw = query.v?.[0];
      if (field === undefined || raw === undefined) return { outputKey: 'failed' };
      const result = await changeSettings(store, { [field]: settingValue(raw) }, SYSTEM_ACTOR);
      console.info(JSON.stringify({ job: 'dev-set', field, ok: result.ok, changed: result.ok ? result.changed : false }));
      return { outputKey: result.ok ? 'passed' : 'failed' };
    }

    const mode = MODES.find((candidate) => action === `mode-${candidate}`);
    if (mode === undefined) return { outputKey: 'failed' };
    const result = await changeSettings(store, { mode }, SYSTEM_ACTOR);
    console.info(JSON.stringify({ job: 'dev-mode', mode, ok: result.ok, changed: result.ok ? result.changed : false }));
    return { outputKey: result.ok ? 'passed' : 'failed' };
  } catch (error) {
    console.error(JSON.stringify({ job: 'dev-trigger', action, threw: describeSqlError(error) }));
    return { outputKey: 'failed' };
  }
}
