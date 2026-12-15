import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARD_AVAILABLE } from '../src/domain/board/available';
import { runBoard } from '../src/pipeline/board';
import { runWriteTool } from '../src/pipeline/run';
import { getSettings, saveSettings } from '../src/resolvers/settings';
import { getApproval } from '../src/resolvers/views';
import type { LlmPort } from '../src/llm/port';
import { world } from './helpers/memory-stores';
import type { World } from './helpers/memory-stores';

/**
 * Forge bills every model token to the app's developer, for every site that installs the app.
 * While the board is locked, nothing an admin, an agent or a stored setting does may reach a
 * model.
 */
const ALICE = { accountId: 'acc-alice' };
const BOB = { accountId: 'acc-bob' };

let w: World;
let asked: number;
const llm: LlmPort = {
  chat: async () => {
    asked += 1;
    return { text: '{}', inputTokens: 1, outputTokens: 1 };
  },
  pricing: async () => null,
};

beforeEach(() => {
  w = world();
  w.deps.boardAvailable = false;
  w.jira.addIssue({ key: 'PROJ-1' });
  w.jira.sessionIsAdmin = true;
  asked = 0;
});

const hold = () => runWriteTool(w.deps, 'create-issue', { projectKey: 'PROJ', issueType: 'Bug', summary: 'Crash on save' }, ALICE);

describe('the review board while it is locked', () => {
  it('cannot be switched on from Settings, and the refusal is not a change', async () => {
    const before = w.entries.length;
    const result = await saveSettings(w.deps, { reviewBoard: true }, BOB);
    expect(result).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect((await w.deps.settings.load()).reviewBoard).toBe(false);
    expect(w.entries).toHaveLength(before);
  });

  it('leaves the other settings as easy to save as before', async () => {
    expect(await saveSettings(w.deps, { reviewBoard: false, holdExpiryHours: 24 }, BOB)).toMatchObject({ ok: true, code: 'SAVED' });
  });

  it('does nothing even where an older version stored it as switched on', async () => {
    await w.deps.settings.save({ ...(await w.deps.settings.load()), reviewBoard: true });
    const held = await hold();
    expect(held.status).toBe('held');
    expect(w.queued).toEqual([]);
    expect(await runBoard({ ...w.deps, llm, callTimeoutMs: 1000 }, held.requestId as string)).toEqual({ status: 'skipped', note: 'locked' });
    expect(asked).toBe(0);
  });

  it('is left out of what the pages are told, and no model list is read', async () => {
    let listed = 0;
    w.deps.models = async () => {
      listed += 1;
      return [];
    };
    expect(await getSettings(w.deps, BOB)).toMatchObject({ ok: true, boardAvailable: false, models: [] });
    expect(listed).toBe(0);
    const held = await hold();
    expect(await getApproval(w.deps, { requestId: held.requestId }, BOB)).toMatchObject({ ok: true, request: { board: null } });
  });
});

describe('the version that ships', () => {
  it('declares no model and no review queue in the manifest while the board is locked', () => {
    const manifest = readFileSync('manifest.yml', 'utf8');
    const index = readFileSync('src/index.ts', 'utf8');
    expect(/^ {2}llm:/m.test(manifest)).toBe(BOARD_AVAILABLE);
    expect(/^ {2}consumer:/m.test(manifest)).toBe(BOARD_AVAILABLE);
    expect(/boardConsumer/.test(index)).toBe(BOARD_AVAILABLE);
  });

  it('is locked', () => {
    expect(BOARD_AVAILABLE).toBe(false);
  });
});
