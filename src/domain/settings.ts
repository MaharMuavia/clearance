import { z } from 'zod';
import type { Json } from './ledger/canonical';
import { EFFECTS } from './policy/model';

/**
 * Site-wide settings. Anything missing or unreadable falls back, field by field, to the
 * strictest value: enforce the policy, and hold what no rule covers.
 */

export const MODES = ['enforce', 'monitor'] as const;
export type Mode = (typeof MODES)[number];

const fields = {
  /** monitor: decisions are recorded but not applied; every permitted write still executes. */
  mode: z.enum(MODES),
  /** What happens to a call no rule matches. */
  defaultEffect: z.enum(EFFECTS),
  /** How long a held request waits for a decision. */
  holdExpiryHours: z.number().int().min(1).max(720),
  /**
   * The Jira group whose members may approve, reject and revert. Null means Jira admins only;
   * admins always may.
   */
  approversGroup: z.string().trim().min(1).max(255).nullable(),
  /** When on, nobody approves their own request. */
  fourEyes: z.boolean(),
  /** Email the approvers group, through Jira, when a change is put on hold. */
  notifyApprovers: z.boolean(),
  /** How long before/after snapshots are kept for reverts. Ledger entries are kept forever. */
  snapshotRetentionDays: z.number().int().min(1).max(365),
  /**
   * Whether held changes are sent to the review board. Every token the board uses is billed
   * to the app's developer, so it is off until an admin turns it on.
   */
  reviewBoard: z.boolean(),
  /** The Forge LLM model id the board's examiners and Arbiter run on. */
  boardModel: z.string().regex(/^claude-[a-z0-9-]{2,60}$/),
  /** Tokens one review may use, input and output together. Zero means no model is ever called. */
  boardTokenBudget: z.number().int().min(0).max(200_000),
  /** Setup checklist: an admin has chosen who approves (a group, or Jira admins only). */
  setupApprovers: z.boolean(),
  /** Setup checklist: an admin has chosen between enforce and monitor. */
  setupMode: z.boolean(),
};

export const settingsSchema = z.object(fields);
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  mode: 'enforce',
  defaultEffect: 'hold',
  holdExpiryHours: 72,
  approversGroup: null,
  fourEyes: true,
  notifyApprovers: true,
  snapshotRetentionDays: 30,
  reviewBoard: false,
  boardModel: 'claude-haiku-5-5',
  boardTokenBudget: 20_000,
  setupApprovers: false,
  setupMode: false,
};

export function parseSettings(stored: unknown): Settings {
  const source = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const pick = <K extends keyof Settings>(key: K): Settings[K] => {
    const parsed = fields[key].safeParse(source[key]);
    return parsed.success ? (parsed.data as Settings[K]) : DEFAULT_SETTINGS[key];
  };
  return {
    mode: pick('mode'),
    defaultEffect: pick('defaultEffect'),
    holdExpiryHours: pick('holdExpiryHours'),
    approversGroup: pick('approversGroup'),
    fourEyes: pick('fourEyes'),
    notifyApprovers: pick('notifyApprovers'),
    snapshotRetentionDays: pick('snapshotRetentionDays'),
    reviewBoard: pick('reviewBoard'),
    boardModel: pick('boardModel'),
    boardTokenBudget: pick('boardTokenBudget'),
    setupApprovers: pick('setupApprovers'),
    setupMode: pick('setupMode'),
  };
}

const patchSchema = settingsSchema.partial().strict();

export type SettingsPatch = Partial<Settings>;
export type SettingsChanges = { [field: string]: { from: Json; to: Json } };

/** Applies a change to the settings. Unknown fields and invalid values are rejected, not ignored. */
export function applySettingsPatch(
  current: Settings,
  patch: unknown,
): { ok: true; settings: Settings; changes: SettingsChanges } | { ok: false; error: string } {
  const parsed = patchSchema.safeParse(patch);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue === undefined ? '' : issue.path.join('.');
    const message = issue === undefined ? 'Invalid settings' : issue.message;
    return { ok: false, error: path === '' ? message : `${path}: ${message}` };
  }
  const settings: Settings = { ...current };
  const changes: SettingsChanges = {};
  for (const key of Object.keys(fields) as Array<keyof Settings>) {
    const value = parsed.data[key];
    if (value === undefined || value === current[key]) continue;
    changes[key] = { from: current[key], to: value };
    (settings as Record<string, unknown>)[key] = value;
  }
  return { ok: true, settings, changes };
}
