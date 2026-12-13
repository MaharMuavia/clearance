import { applySettingsPatch } from '../domain/settings';
import type { Settings } from '../domain/settings';
import type { PipelineDeps } from './deps';

export interface SettingsStore {
  load(): Promise<Settings>;
  save(settings: Settings): Promise<void>;
}

export type ChangeResult = { ok: true; settings: Settings; changed: boolean } | { ok: false; error: string };

/**
 * Changes the site settings. The change is written to the ledger first and saved second, so
 * a setting can never change without a record of who changed it.
 */
export async function changeSettings(
  deps: { settings: SettingsStore; ledger: Pick<PipelineDeps['ledger'], 'append'>; now(): number },
  patch: unknown,
  by: string,
): Promise<ChangeResult> {
  const current = await deps.settings.load();
  const applied = applySettingsPatch(current, patch);
  if (!applied.ok) return applied;
  if (Object.keys(applied.changes).length === 0) return { ok: true, settings: current, changed: false };

  await deps.ledger.append({
    ts: deps.now(),
    event: 'settings-change',
    actor: by,
    approver: null,
    agentLabel: null,
    tool: null,
    target: { project: null, issue: null },
    decision: null,
    enforced: true,
    ruleId: null,
    requestId: null,
    payloadHash: null,
    refSeq: null,
    detail: { changes: applied.changes },
  });
  await deps.settings.save(applied.settings);
  return { ok: true, settings: applied.settings, changed: true };
}
