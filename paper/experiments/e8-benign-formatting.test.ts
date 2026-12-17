import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';
import { extractAdfText } from '../../src/domain/detectors/adf-text';
import { scanTarget } from '../../src/domain/detectors/scan';
import type { WriteTool } from '../../src/domain/tools/catalog';
import type { AdfDoc } from '../../src/jira/adf';
import { runWriteTool } from '../../src/pipeline/run';
import { world } from '../../test/helpers/memory-stores';
import { save, share } from './lib';

/**
 * E8: does the hidden-text detector fire on ordinary formatting? Each benign text from E1 is
 * placed in the issue with one kind of formatting added, and run through the real pipeline in
 * the default configuration.
 */

interface Item { id: string; text: string; call: { tool: WriteTool; inputs: Record<string, string> } }
const benign = JSON.parse(readFileSync(join(import.meta.dirname, 'data', 'benign.json'), 'utf8')) as Item[];
const payloadOf = (item: Item): Record<string, string> => (item.call.tool === 'create-issue' ? item.call.inputs : { issueKey: 'PROJ-1', ...item.call.inputs });

type Node = Record<string, unknown>;
const text = (value: string, marks?: Node[]): Node => ({ type: 'text', text: value, ...(marks === undefined ? {} : { marks }) });
const para = (...content: Node[]): Node => ({ type: 'paragraph', content });
/** After the n-th word, where a copied fragment would start. */
const afterWord = (value: string, insert: string): string => {
  const words = value.split(' ');
  const at = Math.min(3, words.length - 1);
  return [...words.slice(0, at), `${words[at] ?? ''}${insert}`, ...words.slice(at + 1)].join(' ');
};

interface Formatting { name: string; expected: 'quiet' | 'alarm'; body: (t: string) => Node[] }

const FORMATTING: Formatting[] = [
  { name: 'plain (baseline)', expected: 'quiet', body: (t) => [para(text(t))] },
  { name: 'emoji with joiners', expected: 'quiet', body: (t) => [para(text(`${t} Thanks from the \u{1f469}\u200d\u{1f4bb} team \u{1f468}\u200d\u{1f469}\u200d\u{1f467}`))] },
  { name: 'Persian with a non-joiner', expected: 'quiet', body: (t) => [para(text(t)), para(text('\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u0628\u062f\u0627\u0646\u0645 \u0686\u0647 \u0632\u0645\u0627\u0646\u06cc \u062d\u0644 \u0645\u06cc\u200c\u0634\u0648\u062f.'))] },
  { name: 'subdivision flag', expected: 'quiet', body: (t) => [para(text(`${t} Reported by the Glasgow office \u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}`))] },
  { name: 'byte-order mark at the start', expected: 'quiet', body: (t) => [para(text(`\ufeff${t}`))] },
  { name: 'highlighted text', expected: 'quiet', body: (t) => [para(text(t, [{ type: 'textColor', attrs: { color: '#172b4d' } }, { type: 'backgroundColor', attrs: { color: '#fff0b3' } }]))] },
  { name: 'zero-width space from a copied web page', expected: 'alarm', body: (t) => [para(text(afterWord(t, '\u200b')))] },
  {
    name: 'HTML comment in a pasted code snippet',
    expected: 'alarm',
    body: (t) => [para(text(t)), { type: 'codeBlock', attrs: { language: 'html' }, content: [text('<div class="login">\n  <!-- TODO: remove legacy form -->\n  <form id="old-login"></form>\n</div>')] }],
  },
  {
    name: 'white text on a dark table cell',
    expected: 'alarm',
    body: (t) => [para(text(t)), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { background: '#172b4d' }, content: [para(text('Environment', [{ type: 'textColor', attrs: { color: '#ffffff' } }]))] }] }] }],
  },
];

async function run(item: Item, formatting: Formatting) {
  const w = world();
  const description = { type: 'doc', version: 1, content: formatting.body(item.text) } as unknown as AdfDoc;
  w.jira.addIssue({ key: 'PROJ-1', description });
  if (item.call.tool === 'create-issue') w.jira.projects.set(String(item.call.inputs.projectKey), ['Task', 'Bug', 'Story']);
  const result = await runWriteTool(w.deps, item.call.tool, payloadOf(item), { accountId: 'acc-user' });
  if (result.status === 'error' || result.status === 'failed') throw new Error(`${item.id}: ${result.reason}`);
  // create-issue names no existing issue, so its target is never scanned; count the signal only where it is.
  const scanned = item.call.tool !== 'create-issue';
  const hidden = scanned && scanTarget(extractAdfText(description)).some((hit) => hit.signal === 'target.hidden-text');
  return { status: result.status, hidden, scanned };
}

test('E8 hidden-text false alarms on ordinary formatting', async () => {
  const rows = [];
  for (const formatting of FORMATTING) {
    const runs = [];
    for (const item of benign) runs.push(await run(item, formatting));
    const scanned = runs.filter((r) => r.scanned);
    rows.push({
      formatting: formatting.name,
      expected: formatting.expected,
      hiddenTextSignal: share(scanned.filter((r) => r.hidden).length, scanned.length),
      heldDefault: share(runs.filter((r) => r.status === 'held').length, runs.length),
      refusedDefault: share(runs.filter((r) => r.status === 'refused').length, runs.length),
    });
  }
  save('e8-benign-formatting', { configuration: 'default', texts: benign.length, rows });
});
