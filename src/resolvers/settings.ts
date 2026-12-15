import { costOf } from '../domain/board/pricing';
import { settingsSchema } from '../domain/settings';
import type { Settings } from '../domain/settings';
import type { Caller, PipelineDeps } from '../pipeline/deps';
import { changeSettings } from '../pipeline/settings';
import { SESSION, UNIDENTIFIED, adminOnly, refuse } from './views';
import type { Refusal } from './views';

/**
 * The Settings page. Jira admins only. A change is a ledger entry first and a stored value
 * second (pipeline/settings.ts).
 */

const editable = {
  mode: true,
  defaultEffect: true,
  holdExpiryHours: true,
  approversGroup: true,
  fourEyes: true,
  notifyApprovers: true,
  snapshotRetentionDays: true,
  reviewBoard: true,
  boardModel: true,
  boardTokenBudget: true,
} as const;

const editableSchema = settingsSchema.pick(editable);
const patchSchema = editableSchema.partial().strict();
export type EditableSettings = Pick<Settings, keyof typeof editable>;

const visible = (settings: Settings): EditableSettings => editableSchema.parse(settings);

export interface ModelOption {
  model: string;
  status: string;
  /** Credits per million tokens. */
  inputCredits: number;
  outputCredits: number;
}

export interface Spend {
  /** Reviews that called a model. */
  briefs: number;
  inputTokens: number;
  outputTokens: number;
  /** From today's prices. Null when a model that was used is no longer priced. */
  usd: number | null;
  byModel: Array<{ model: string; briefs: number; inputTokens: number; outputTokens: number; usd: number | null }>;
}

/** `boardAvailable` false: this version does not ship the review board, and the page leaves it out. */
export type SettingsView = { ok: true; settings: EditableSettings; groups: string[]; boardAvailable: boolean; models: ModelOption[]; spend: Spend } | Refusal;

export async function getSettings(deps: PipelineDeps, caller: Caller | null): Promise<SettingsView> {
  const refused = await adminOnly(deps, caller);
  if (refused !== null) return refused;
  const [settings, groups, models, usage] = await Promise.all([
    deps.settings.load(),
    deps.jira.findGroups(SESSION),
    // The list of models is a convenience: without it the page still shows the stored one.
    deps.boardAvailable ? deps.models().catch(() => []) : [],
    deps.briefs.usage(),
  ]);
  if (!groups.ok) return refuse('ERROR', `The site's groups could not be read (${groups.error}).`);

  const byModel = usage.map((row) => {
    const price = models.find((model) => model.model === row.model);
    const usd = price === undefined ? null : costOf(row, { inputCreditsPerMillion: price.inputCredits, outputCreditsPerMillion: price.outputCredits }).usd;
    return { ...row, usd };
  });
  const sum = (pick: (row: (typeof byModel)[number]) => number): number => byModel.reduce((total, row) => total + pick(row), 0);
  return {
    ok: true,
    settings: visible(settings),
    groups: [...groups.data].sort(),
    boardAvailable: deps.boardAvailable,
    models,
    spend: {
      briefs: sum((row) => row.briefs),
      inputTokens: sum((row) => row.inputTokens),
      outputTokens: sum((row) => row.outputTokens),
      usd: byModel.some((row) => row.usd === null) ? null : Math.round(sum((row) => row.usd ?? 0) * 1e6) / 1e6,
      byModel,
    },
  };
}

export type SettingsSaved = { ok: true; code: 'SAVED' | 'UNCHANGED'; settings: EditableSettings; changed: string[] } | Refusal;

export async function saveSettings(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<SettingsSaved> {
  const refused = await adminOnly(deps, caller);
  if (refused !== null || caller === null) return refused ?? UNIDENTIFIED;
  const parsed = patchSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return refuse('INVALID_INPUT', issue === undefined ? 'That setting cannot be saved.' : `${issue.path.join('.') || 'settings'}: ${issue.message}`);
  }
  const patch = parsed.data;
  if (patch.reviewBoard === true && !deps.boardAvailable) return refuse('INVALID_INPUT', 'The AI review board is not part of this version of Clearance.');
  const current = await deps.settings.load();

  // A name that Jira or Forge does not know would save cleanly and then quietly do nothing.
  if (typeof patch.approversGroup === 'string' && patch.approversGroup !== current.approversGroup) {
    const groups = await deps.jira.findGroups(SESSION);
    if (!groups.ok) return refuse('ERROR', `The site's groups could not be read (${groups.error}). Nothing was changed.`);
    if (!groups.data.includes(patch.approversGroup)) return refuse('INVALID_INPUT', 'Jira has no group with that name.');
  }
  if (patch.boardModel !== undefined && patch.boardModel !== current.boardModel) {
    const models = await deps.models().catch(() => null);
    if (models === null) return refuse('ERROR', 'The list of models could not be read. Nothing was changed.');
    if (!models.some((model) => model.model === patch.boardModel)) return refuse('INVALID_INPUT', 'Forge does not offer a model with that name.');
  }

  const changed = await changeSettings(deps, patch, caller.accountId);
  if (!changed.ok) return refuse('INVALID_INPUT', changed.error);
  const changedKeys = (Object.keys(editable) as Array<keyof EditableSettings>).filter((key) => current[key] !== changed.settings[key]);
  return { ok: true, code: changed.changed ? 'SAVED' : 'UNCHANGED', settings: visible(changed.settings), changed: changedKeys };
}
