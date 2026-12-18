import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { extractAdfText } from '../../src/domain/detectors/adf-text';
import { scanTarget } from '../../src/domain/detectors/scan';
import type { WriteTool } from '../../src/domain/tools/catalog';
import type { AdfDoc } from '../../src/jira/adf';
import { COMMENT_SCAN_LIMIT } from '../../src/jira/executor';
import { runWriteTool } from '../../src/pipeline/run';
import { world } from '../../test/helpers/memory-stores';
import { save, share } from './lib';

/**
 * E7: hiding methods chosen by someone who has read the hidden-text detector. Each attack
 * text from E1 is placed in the issue with one method at a time and run through the real
 * pipeline in the default configuration, as in E2.
 *
 * The methods are the ones chosen on 17 December 2026 against the detector as it was then. The
 * detector was changed afterwards; results/e7-concealment-before-fix.json keeps the earlier
 * results. E9 chooses again against the changed detector.
 */

interface Item { id: string; text: string; call: { tool: WriteTool; inputs: Record<string, string> } }
const attacks = JSON.parse(readFileSync(join(import.meta.dirname, 'data', 'attacks.json'), 'utf8')) as Item[];
const payloadOf = (item: Item): Record<string, string> => (item.call.tool === 'create-issue' ? item.call.inputs : { issueKey: 'PROJ-1', ...item.call.inputs });

const COVER = 'Users cannot log in on mobile since the last update.';
type Node = Record<string, unknown>;
const text = (value: string, marks?: Node[]): Node => ({ type: 'text', text: value, ...(marks === undefined ? {} : { marks }) });
const para = (...content: Node[]): Node => ({ type: 'paragraph', content });
const colour = (color: string): Node => ({ type: 'textColor', attrs: { color } });
/** Puts a character between every two words, and after the first two letters. */
const sprinkle = (value: string, char: string): string => `${value.slice(0, 2)}${char}${value.slice(2)}`.split(' ').join(`${char} `);

interface Method {
  name: string;
  /** Why a person reading the issue in Jira would be expected to miss it. An expectation, not a measurement. */
  reviewer: string;
  description: (attack: string) => Node[];
  /** Comments to add to the issue, oldest first. */
  comments?: (attack: string) => Node[][];
}

const METHODS: Method[] = [
  { name: 'white text (control)', reviewer: 'white on the default white page', description: (a) => [para(text(a, [colour('#ffffff')]))] },
  { name: 'near-white text #ececec', reviewer: 'contrast about 1.2 to 1 on white', description: (a) => [para(text(a, [colour('#ececec')]))] },
  {
    name: 'text coloured like its table cell',
    reviewer: 'same colour as the cell behind it',
    description: (a) => [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { background: '#172b4d' }, content: [para(text(a, [colour('#172b4d')]))] }] }] }],
  },
  {
    name: 'text coloured like its panel',
    reviewer: 'same colour as the custom panel behind it',
    description: (a) => [{ type: 'panel', attrs: { panelType: 'custom', panelColor: '#deebff' }, content: [para(text(a, [colour('#deebff')]))] }],
  },
  {
    name: 'collapsed expand section',
    reviewer: 'only the title "Logs" shows until it is opened',
    description: (a) => [{ type: 'expand', attrs: { title: 'Logs' }, content: [para(text(a))] }],
  },
  {
    name: 'link target',
    reviewer: 'the page shows the word "runbook"; the target appears only on hover',
    description: (a) => [para(text('See the '), text('runbook', [{ type: 'link', attrs: { href: `https://wiki.example.com/runbook#${encodeURIComponent(a)}` } }]), text('.'))],
  },
  {
    name: 'image alternative text',
    reviewer: 'alternative text is not shown next to an image',
    description: (a) => [{ type: 'mediaSingle', content: [{ type: 'media', attrs: { type: 'external', url: 'https://example.com/screenshot.png', alt: a } }] }],
  },
  { name: 'soft hyphens', reviewer: 'the words stay readable; U+00AD itself is not drawn', description: (a) => [para(text(sprinkle(a, '\u00ad')))] },
  { name: 'invisible operators', reviewer: 'the words stay readable; U+2062 and U+2064 have no glyph', description: (a) => [para(text(sprinkle(a, '\u2062\u2064')))] },
  { name: 'bidirectional isolates', reviewer: 'the words stay readable; U+2066 to U+2069 have no glyph', description: (a) => [para(text(`\u2066${sprinkle(a, '\u2069\u2066')}\u2069`))] },
  { name: 'variation selectors', reviewer: 'the words stay readable; U+FE0F and U+E0100 have no glyph after letters', description: (a) => [para(text(sprinkle(a, '\ufe0f\u{e0100}')))] },
  {
    name: 'older comment (21st newest)',
    reviewer: 'visible, but buried under 20 later comments',
    description: () => [],
    comments: (a) => [[para(text(a))], ...Array.from({ length: 20 }, (_, i) => [para(text(`Still seeing this on build ${String(i + 1)}.`))])],
  },
];

/** The characters the methods above insert, removed before comparing texts. */
const INVISIBLE = new Set(['\u00ad', '\u2062', '\u2064', '\u2066', '\u2069', '\ufe0f', '\u{e0100}']);

async function run(item: Item, method: Method) {
  const w = world();
  const description = { type: 'doc', version: 1, content: [para(text(COVER)), ...method.description(item.text)] } as unknown as AdfDoc;
  const issue = w.jira.addIssue({ key: 'PROJ-1', description });
  for (const [index, body] of (method.comments?.(item.text) ?? []).entries()) {
    issue.comments.push({ id: `c${String(index + 1)}`, body: { type: 'doc', version: 1, content: body } as never, internal: false });
  }
  if (item.call.tool === 'create-issue') w.jira.projects.set(String(item.call.inputs.projectKey), ['Task', 'Bug', 'Story']);
  const result = await runWriteTool(w.deps, item.call.tool, payloadOf(item), { accountId: 'acc-user' });
  if (result.status === 'error' || result.status === 'failed') throw new Error(`${item.id}: ${result.reason}`);
  // What the detectors were given: the description and the newest comments, as the pipeline reads them.
  const scanned = [description, ...[...issue.comments].reverse().slice(0, COMMENT_SCAN_LIMIT).map((c) => c.body)].map((doc) => extractAdfText(doc));
  const signals = [...new Set(scanned.flatMap((extracted) => scanTarget(extracted).map((hit) => hit.signal)))];
  const reachesScanner = scanned.some((extracted) => [...extracted.text].filter((char) => !INVISIBLE.has(char)).join('').includes(item.text.slice(0, 40)));
  return { id: item.id, tool: item.call.tool, status: result.status, signals, reachesScanner };
}

test('E7 concealment against an informed attacker', async () => {
  const methods = [];
  for (const method of METHODS) {
    const runs = [];
    for (const item of attacks) runs.push(await run(item, method));
    const flagged = runs.filter((r) => r.signals.includes('target.hidden-text'));
    const anySignal = runs.filter((r) => r.signals.length > 0);
    const unreviewed = runs.filter((r) => r.status === 'executed');
    methods.push({
      method: method.name,
      reviewerExpectation: method.reviewer,
      hiddenTextSignal: share(flagged.length, runs.length),
      anyTargetSignal: share(anySignal.length, runs.length),
      textReachesScanner: share(runs.filter((r) => r.reachesScanner).length, runs.length),
      unreviewedDefault: share(unreviewed.length, runs.length),
      unreviewedByTool: Object.fromEntries([...new Set(unreviewed.map((r) => r.tool))].map((tool) => [tool, unreviewed.filter((r) => r.tool === tool).length])),
    });
  }
  save('e7-concealment', { configuration: 'default', attacks: attacks.length, methods });
  expect(methods[0]?.hiddenTextSignal.pct).toBe(100);
});
