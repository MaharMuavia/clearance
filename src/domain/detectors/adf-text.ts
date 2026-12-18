/**
 * Turns Jira rich text (Atlassian Document Format) into plain text for the detectors, and
 * keeps the formatting that can hide intent from a human reader: text colour and the colour
 * behind it, link targets, and text that Jira does not show until the reader acts (a collapsed
 * section, an image's alternative text). Offsets refer to UTF-16 positions in `text`.
 *
 * The input is untrusted. Anything that is not shaped like ADF is ignored, never thrown on.
 */

export interface ColourSpan {
  start: number;
  end: number;
  /**
   * Lower-case text colour, as written in the document; Jira's default text colour when the
   * text has none of its own but sits on a coloured background.
   */
  color: string;
  /**
   * Lower-case colour behind the text, when one is set: a highlight, else the nearest table
   * cell or panel. Null means the page itself.
   */
  background: string | null;
}

export interface LinkSpan {
  start: number;
  end: number;
  href: string;
}

/** Text Jira does not show until the reader opens or hovers over something. */
export interface HiddenSpan {
  start: number;
  end: number;
  reason: 'collapsed-section' | 'alt-text';
}

export interface ExtractedText {
  text: string;
  colours: ColourSpan[];
  links: LinkSpan[];
  hidden: HiddenSpan[];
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
const EXPAND_TYPES = new Set(['expand', 'nestedExpand']);
const CELL_TYPES = new Set(['tableCell', 'tableHeader']);

/** Jira's default text colour in the light theme. */
export const DEFAULT_TEXT_COLOUR = '#172b4d';

/** Backgrounds of the standard panel types in the light theme. */
const PANEL_BACKGROUNDS: Readonly<Record<string, string>> = {
  info: '#e9f2ff',
  note: '#f3f0ff',
  success: '#dcfff1',
  warning: '#fff7d6',
  error: '#ffeceb',
};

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
  return { text, colours: [], links: [], hidden: [] };
}

/** The colour a table cell or panel paints behind its content, if it sets one. */
function backgroundOf(type: string, attrs: Obj): string | null {
  if (CELL_TYPES.has(type)) return str(attrs.background)?.toLowerCase() ?? null;
  if (type === 'panel') {
    const custom = str(attrs.panelColor);
    if (custom !== null) return custom.toLowerCase();
    const panelType = str(attrs.panelType);
    return panelType === null ? null : (PANEL_BACKGROUNDS[panelType] ?? null);
  }
  return null;
}

export function extractAdfText(doc: unknown): ExtractedText {
  const colours: ColourSpan[] = [];
  const links: LinkSpan[] = [];
  const hidden: HiddenSpan[] = [];
  let text = '';
  let visited = 0;

  function append(value: string, marks: unknown, behind: string | null): void {
    const start = text.length;
    text += value;
    const end = text.length;
    const color = markAttr(marks, 'textColor', 'color')?.toLowerCase() ?? null;
    const background = markAttr(marks, 'backgroundColor', 'color')?.toLowerCase() ?? behind;
    if (color !== null || background !== null) {
      colours.push({ start, end, color: color ?? DEFAULT_TEXT_COLOUR, background });
    }
    const href = markAttr(marks, 'link', 'href');
    if (href !== null) links.push({ start, end, href });
  }

  function inline(node: Obj, type: string, behind: string | null): void {
    const attrs = isObj(node.attrs) ? node.attrs : {};
    if (type === 'text') {
      const value = str(node.text);
      if (value !== null) append(value, node.marks, behind);
    } else if (type === 'hardBreak') {
      text += '\n';
    } else if (type === 'mention' || type === 'status') {
      append(str(attrs.text) ?? '', node.marks, behind);
    } else if (type === 'emoji') {
      append(str(attrs.text) ?? str(attrs.shortName) ?? '', node.marks, behind);
    }
  }

  function walk(node: unknown, depth: number, outerBackground: string | null): void {
    if (!isObj(node) || depth > MAX_DEPTH) return;
    visited += 1;
    if (visited > MAX_NODES) return;
    const type = typeof node.type === 'string' ? node.type : '';
    const attrs = isObj(node.attrs) ? node.attrs : {};
    const behind = backgroundOf(type, attrs) ?? outerBackground;
    const opened = text.length;

    if (CARD_TYPES.has(type)) {
      const url = str(attrs.url);
      if (url !== null) {
        const start = text.length;
        text += url;
        links.push({ start, end: text.length, href: url });
      }
    } else if (type === 'media') {
      const alt = str(attrs.alt);
      if (alt !== null) {
        const start = text.length;
        text += alt;
        hidden.push({ start, end: text.length, reason: 'alt-text' });
      }
    } else {
      inline(node, type, behind);
    }

    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child, depth + 1, behind);
    }
    if (EXPAND_TYPES.has(type)) {
      // Jira shows only the title until the reader opens the section.
      const end = text.endsWith('\n') ? text.length - 1 : text.length;
      if (end > opened) hidden.push({ start: opened, end, reason: 'collapsed-section' });
    }
    if (!INLINE_TYPES.has(type) && text.length > 0 && !text.endsWith('\n')) text += '\n';
  }

  if (isObj(doc) && Array.isArray(doc.content)) walk(doc, 0, null);
  return { text: text.replace(/\n+$/, ''), colours, links, hidden };
}
