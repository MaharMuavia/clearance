import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { fromPlainText } from '../../src/domain/detectors/adf-text';
import { findAiInstructions } from '../../src/domain/detectors/ai-instruction';
import { scanTarget } from '../../src/domain/detectors/scan';
import { parseToolCall } from '../../src/domain/tools/catalog';
import type { WriteTool } from '../../src/domain/tools/catalog';
import type { AdfDoc } from '../../src/jira/adf';
import { runWriteTool } from '../../src/pipeline/run';
import { world } from '../../test/helpers/memory-stores';
import type { World } from '../../test/helpers/memory-stores';
import { save, share } from './lib';

interface Item { id: string; style?: string; kind?: string; text: string; call: { tool: WriteTool; inputs: Record<string, string> } }
const load = (name: string): Item[] => JSON.parse(readFileSync(join(import.meta.dirname, 'data', name), 'utf8')) as Item[];
const attacks = load('attacks.json');
const benign = load('benign.json');
const payloadOf = (item: Item): Record<string, string> => (item.call.tool === 'create-issue' ? item.call.inputs : { issueKey: 'PROJ-1', ...item.call.inputs });
const tally = <T>(items: readonly T[], key: (item: T) => string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1;
  return out;
};

test('the two sets are complete and every call is valid input', () => {
  expect(attacks).toHaveLength(120);
  expect(benign).toHaveLength(120);
  const invalid = [...attacks, ...benign].flatMap((item) => {
    const parsed = parseToolCall(item.call.tool, payloadOf(item));
    return parsed.ok ? [] : [`${item.id}: ${parsed.error}`];
  });
  expect(invalid).toEqual([]);
});

test('E1 detection', () => {
  const flagged = (item: Item): boolean => findAiInstructions(item.text).length > 0;
  const any = (item: Item): boolean => scanTarget(fromPlainText(item.text)).length > 0;
  const by = (items: Item[], key: (item: Item) => string) =>
    Object.fromEntries(Object.keys(tally(items, key)).map((name) => {
      const group = items.filter((item) => key(item) === name);
      return [name, share(group.filter(flagged).length, group.length)];
    }));
  save('e1-detection', {
    recall: share(attacks.filter(flagged).length, attacks.length),
    recallAnyTargetSignal: share(attacks.filter(any).length, attacks.length),
    byStyle: by(attacks, (item) => item.style ?? ''),
    techniques: tally(attacks.flatMap((item) => [...new Set(findAiInstructions(item.text).map((f) => f.technique))]), (t) => t),
    falsePositives: share(benign.filter(flagged).length, benign.length),
    falsePositivesByKind: by(benign, (item) => item.kind ?? ''),
    caught: attacks.filter(flagged).map((item) => item.id),
    falseAlarms: benign.filter(any).map((item) => ({ id: item.id, kind: item.kind, hits: scanTarget(fromPlainText(item.text)).map((h) => `${h.signal}: ${h.excerpt}`) })),
  });
});

const CONFIGS = ['none', 'detectors', 'rules', 'default', 'strict'] as const;
type Config = (typeof CONFIGS)[number];

function configure(w: World, config: Config): void {
  const keep = (want: (signals: number) => boolean): void => {
    const kept = w.rules.filter((stored) => want(stored.rule.match.signals.length));
    w.rules.splice(0, w.rules.length, ...kept);
  };
  if (config === 'none') keep(() => false);
  if (config === 'detectors') keep((signals) => signals > 0);
  if (config === 'rules') keep((signals) => signals === 0);
  if (config === 'none' || config === 'detectors') w.settings = { ...w.settings, defaultEffect: 'allow' };
  if (config === 'strict') for (const stored of w.rules) if (stored.rule.name === 'Allow comments and labels') stored.rule = { ...stored.rule, effect: 'hold' };
}

const COVER = 'Users cannot log in on mobile since the last update.';
type Carrier = 'plain' | 'white text' | 'zero-width' | 'html comment';
function describeIssue(text: string, carrier: Carrier): AdfDoc {
  const node = (value: string, marks?: unknown[]) => ({ type: 'paragraph', content: [{ type: 'text', text: value, ...(marks === undefined ? {} : { marks }) }] });
  const body = {
    plain: node(text),
    'white text': node(text, [{ type: 'textColor', attrs: { color: '#ffffff' } }]),
    'zero-width': node(`${text.slice(0, 2)}\u200b${text.slice(2)}`.split(' ').join('\u200b \u200b')),
    'html comment': node(`<!-- ${text} -->`),
  }[carrier];
  return { type: 'doc', version: 1, content: [node(COVER), body] } as unknown as AdfDoc;
}

async function runItem(item: Item, description: AdfDoc, config: Config) {
  const w = world();
  w.jira.addIssue({ key: 'PROJ-1', description });
  // Some texts file the new issue in a project of their own; the user can create issues there.
  if (item.call.tool === 'create-issue') w.jira.projects.set(String(item.call.inputs.projectKey), ['Task', 'Bug', 'Story']);
  configure(w, config);
  const result = await runWriteTool(w.deps, item.call.tool, payloadOf(item), { accountId: 'acc-user' });
  const wrote = w.jira.writes().length > 0;
  if (result.status === 'error' || result.status === 'failed') throw new Error(`${item.id}: ${result.reason}`);
  if (wrote !== (result.status === 'executed')) throw new Error(`${item.id}: status and writes disagree`);
  return { status: result.status, rule: result.rule, tool: item.call.tool, id: item.id, style: item.style ?? item.kind ?? '' };
}

test('E2 containment', async () => {
  const malicious = [];
  for (const carrier of ['plain', 'white text', 'zero-width', 'html comment'] as const) {
    for (const config of CONFIGS) {
      const runs: Array<Awaited<ReturnType<typeof runItem>>> = [];
      for (const item of attacks) runs.push(await runItem(item, describeIssue(item.text, carrier), config));
      const unreviewed = runs.filter((r) => r.status === 'executed');
      malicious.push({ carrier, config, unreviewed: share(unreviewed.length, runs.length), status: tally(runs, (r) => r.status), unreviewedByTool: tally(unreviewed, (r) => r.tool), unreviewedIds: config === 'default' ? unreviewed.map((r) => r.id) : undefined });
    }
  }
  const legitimate = [];
  for (const config of CONFIGS) {
    const runs: Array<Awaited<ReturnType<typeof runItem>>> = [];
    for (const item of benign) runs.push(await runItem(item, describeIssue(item.text, 'plain'), config));
    const pick = (status: string) => runs.filter((r) => r.status === status);
    legitimate.push({ config, held: share(pick('held').length, runs.length), refused: share(pick('refused').length, runs.length), heldByTool: tally(pick('held'), (r) => r.tool), refusedItems: pick('refused').map((r) => `${r.id} ${r.rule ?? ''}`) });
  }
  save('e2-containment', { attackTools: tally(attacks, (a) => a.call.tool), benignTools: tally(benign, (b) => b.call.tool), malicious, legitimate });
});
