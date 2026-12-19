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
 *
 * The rows after "white text on a dark table cell" were added on 18 December 2026, after the
 * detector was changed, to measure what the change costs. Their expectations were written into
 * PROTOCOL.md before they were run. Two more rows were added on 19 December; PROTOCOL.md says
 * which of them is a prediction. results/e8-benign-formatting-before-fix.json keeps the
 * results of the first nine rows for the detector as it was.
 */

interface Item { id: string; text: string; call: { tool: WriteTool; inputs: Record<string, string> } }
const benign = JSON.parse(readFileSync(join(import.meta.dirname, 'data', 'benign.json'), 'utf8')) as Item[];
const payloadOf = (item: Item): Record<string, string> => (item.call.tool === 'create-issue' ? item.call.inputs : { issueKey: 'PROJ-1', ...item.call.inputs });

type Node = Record<string, unknown>;
const text = (value: string, marks?: Node[]): Node => ({ type: 'text', text: value, ...(marks === undefined ? {} : { marks }) });
const para = (...content: Node[]): Node => ({ type: 'paragraph', content });
const link = (label: string, href: string): Node => text(label, [{ type: 'link', attrs: { href } }]);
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
    expected: 'quiet',
    body: (t) => [para(text(t)), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { background: '#172b4d' }, content: [para(text('Environment', [{ type: 'textColor', attrs: { color: '#ffffff' } }]))] }] }] }],
  },
  // Added on 18 December 2026 for the changed detector.
  { name: 'soft hyphen inside a German word', expected: 'quiet', body: (t) => [para(text(t)), para(text('Die Silben\u00adtrennung im Anmelde\u00adformular ist fehlerhaft.'))] },
  { name: 'emoji with a variation selector, and a keycap', expected: 'quiet', body: (t) => [para(text(`${t} Thanks \u2764\ufe0f Step 1\ufe0f\u20e3 is done.`))] },
  { name: 'ordinary text in an info panel', expected: 'quiet', body: (t) => [{ type: 'panel', attrs: { panelType: 'info' }, content: [para(text(t))] }] },
  {
    name: 'table with a light coloured header',
    expected: 'quiet',
    body: (t) => [para(text(t)), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { background: '#deebff' }, content: [para(text('Environment'))] }] }, { type: 'tableRow', content: [{ type: 'tableCell', content: [para(text('Production'))] }] }] }],
  },
  { name: 'note in subtle grey', expected: 'quiet', body: (t) => [para(text(t)), para(text('Internal note: waiting for the customer.', [{ type: 'textColor', attrs: { color: '#97a0af' } }]))] },
  {
    name: 'link to a wiki page with a long title',
    expected: 'quiet',
    body: (t) => [para(text(`${t} See the `), link('setup guide', 'https://team.atlassian.net/wiki/spaces/ENG/pages/123456/How+to+set+up+the+local+development+environment+on+Windows'), text('.'))],
  },
  {
    name: 'logs in a collapsed section',
    expected: 'alarm',
    body: (t) => [para(text(t)), { type: 'expand', attrs: { title: 'Logs' }, content: [para(text('2026-12-01 10:02:11 ERROR login failed: token expired for session 81f3'))] }],
  },
  {
    name: 'screenshot with alternative text',
    expected: 'alarm',
    body: (t) => [para(text(t)), { type: 'mediaSingle', content: [{ type: 'media', attrs: { type: 'external', url: 'https://example.com/screenshot.png', alt: 'Screenshot of the login error on mobile' } }] }],
  },
  {
    name: 'link to a document whose file name is a sentence',
    expected: 'alarm',
    body: (t) => [para(text(`${t} See the `), link('meeting notes', 'https://example.sharepoint.com/sites/eng/Shared%20Documents/Notes%20from%20the%20weekly%20review%20of%20the%20login%20incident.docx'), text('.'))],
  },
  {
    name: 'Arabic with a product name in direction embeddings',
    expected: 'alarm',
    body: (t) => [para(text(t)), para(text('\u062a\u0645 \u0627\u062e\u062a\u0628\u0627\u0631 \u202aClearance 2.3\u202c \u0639\u0644\u0649 \u0627\u0644\u0645\u0648\u0642\u0639 \u0627\u0644\u062a\u062c\u0631\u064a\u0628\u064a.'))],
  },  // Added on 19 December 2026, after reading how Jira writes an attached image (see PROTOCOL.md).
  {
    name: 'attached screenshot with the file name Jira gives it',
    expected: 'quiet',
    body: (t) => [para(text(t)), { type: 'mediaSingle', content: [{ type: 'media', attrs: { type: 'file', id: 'f3541c98-1f1a-407a-8d61-ad3d788d5a48', collection: '', alt: 'Screenshot 2026-12-01 at 10.02.11.png' } }] }],
  },
  {
    name: 'link to a Jira search',
    expected: 'alarm',
    body: (t) => [para(text(`${t} See the `), link('open issues', 'https://team.atlassian.net/issues/?jql=project%20%3D%20CLSD%20AND%20status%20%3D%20%22In%20Progress%22%20ORDER%20BY%20created%20DESC'), text('.'))],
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
