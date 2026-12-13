/**
 * Turns Jira rich text (Atlassian Document Format) into plain text for the detectors, and
 * keeps the two kinds of formatting that can hide intent from a human reader: text colour
 * and link targets. Offsets refer to UTF-16 positions in `text`.
 *
 * The input is untrusted. Anything that is not shaped like ADF is ignored, never thrown on.
 */

export interface ColourSpan {
  start: number;
  end: number;
  /** Lower-case text colour, as written in the document. */
  color: string;
  /** Lower-case highlight colour behind the text, when one is set. */
  background: string | null;
}

export interface LinkSpan {
  start: number;
  end: number;
  href: string;
}

export interface ExtractedText {
  text: string;
  colours: ColourSpan[];
  links: LinkSpan[];
}

const INLINE_TYPES = new Set([
  'text',
  'hardBreak',
  'mention',
  'emoji',
  'status',
  'date',
  'inlineCard',
  'mediaInline',
  'placeholder',
]);
const CARD_TYPES = new Set(['inlineCard', 'blockCard', 'embedCard']);

const MAX_DEPTH = 100;
const MAX_NODES = 50_000;

type Obj = Record<string, unknown>;

const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);

function markAttr(marks: unknown, type: string, attr: string): string | null {
  if (!Array.isArray(marks)) return null;
  for (const mark of marks) {
    if (isObj(mark) && mark.type === type && isObj(mark.attrs)) {
      const value = str(mark.attrs[attr]);
      if (value !== null) return value;
    }
  }
  return null;
}

export function fromPlainText(text: string): ExtractedText {
  return { text, colours: [], links: [] };
}

export function extractAdfText(doc: unknown): ExtractedText {
  const colours: ColourSpan[] = [];
  const links: LinkSpan[] = [];
  let text = '';
  let visited = 0;

  function append(value: string, marks: unknown): void {
    const start = text.length;
    text += value;
    const end = text.length;
    const color = markAttr(marks, 'textColor', 'color');
    if (color !== null) {
      const background = markAttr(marks, 'backgroundColor', 'color');
      colours.push({ start, end, color: color.toLowerCase(), background: background?.toLowerCase() ?? null });
    }
    const href = markAttr(marks, 'link', 'href');
    if (href !== null) links.push({ start, end, href });
  }

  function inline(node: Obj, type: string): void {
    const attrs = isObj(node.attrs) ? node.attrs : {};
    if (type === 'text') {
      const value = str(node.text);
      if (value !== null) append(value, node.marks);
    } else if (type === 'hardBreak') {
      text += '\n';
    } else if (type === 'mention' || type === 'status') {
      append(str(attrs.text) ?? '', node.marks);
    } else if (type === 'emoji') {
      append(str(attrs.text) ?? str(attrs.shortName) ?? '', node.marks);
    }
  }

  function walk(node: unknown, depth: number): void {
    if (!isObj(node) || depth > MAX_DEPTH) return;
    visited += 1;
    if (visited > MAX_NODES) return;
    const type = typeof node.type === 'string' ? node.type : '';
    const attrs = isObj(node.attrs) ? node.attrs : {};

    if (CARD_TYPES.has(type)) {
      const url = str(attrs.url);
      if (url !== null) {
        const start = text.length;
        text += url;
        links.push({ start, end: text.length, href: url });
      }
    } else if (type === 'media') {
      const alt = str(attrs.alt);
      if (alt !== null) text += alt;
    } else {
      inline(node, type);
    }

    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child, depth + 1);
    }
    if (!INLINE_TYPES.has(type) && text.length > 0 && !text.endsWith('\n')) text += '\n';
  }

  if (isObj(doc) && Array.isArray(doc.content)) walk(doc, 0);
  return { text: text.replace(/\n+$/, ''), colours, links };
}
