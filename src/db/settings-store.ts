import { kvs } from '@forge/kvs';
import { parseSettings } from '../domain/settings';
import type { SettingsStore } from '../pipeline/settings';

/** Site settings live in the Forge key-value store, which is scoped to this installation. */
const SETTINGS_KEY = 'settings';

export const settingsStore: SettingsStore = {
  async load() {
    // A read failure throws, and the pipeline then changes nothing. Only a missing or
    // unreadable value falls back to the strict defaults.
    return parseSettings(await kvs.get<unknown>(SETTINGS_KEY));
  },
  async save(settings) {
    await kvs.set(SETTINGS_KEY, settings);
  },
};
