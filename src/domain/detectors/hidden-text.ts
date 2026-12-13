import type { ExtractedText } from './adf-text';
import { clip, withoutOverlaps } from './finding';
import type { Finding } from './finding';

/**
 * Text a human reviewer would not see but a language model would read:
 * invisible characters, direction overrides, Unicode tag characters, HTML comments, and text
 * coloured to disappear into its background.
 *
 * Legitimate uses are left alone: a joiner inside an emoji sequence or inside a script that
 * needs it (Persian, Urdu, Hindi), a byte-order mark at the start, and flag emoji.
 */

const ZWSP = 0x200b;
const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const WORD_JOINER = 0x2060;
const BOM = 0xfeff;
const MONGOLIAN_VOWEL_SEPARATOR = 0x180e;
const LRO = 0x202d;
const RLO = 0x202e;
const TAG_HIGH = 0xdb40;
const TAG_LOW_START = 0xdc00;
const TAG_LOW_END = 0xdc7f;

const isInvisible = (code: number): boolean =>
  code === ZWSP ||
  code === ZWNJ ||
  code === ZWJ ||
  code === WORD_JOINER ||
  code === BOM ||
  code === MONGOLIAN_VOWEL_SEPARATOR;
const isOverride = (code: number): boolean => code === LRO || code === RLO;
const isTagAt = (text: string, index: number): boolean => {
  if (text.charCodeAt(index) !== TAG_HIGH) return false;
  const low = text.charCodeAt(index + 1);
  return low >= TAG_LOW_START && low <= TAG_LOW_END;
};

const codePoints = (run: string): string =>
  clip(
    Array.from(run, (char) => `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`).join(' '),
  );

function scanCharacters(text: string): Finding[] {
  const findings: Finding[] = [];
  let i = text.charCodeAt(0) === BOM ? 1 : 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);

    if (isInvisible(code)) {
      let end = i + 1;
      while (end < text.length && isInvisible(text.charCodeAt(end))) end += 1;
      // A single joiner between two non-ASCII characters is how emoji sequences and several
      // scripts are written.
      const lone = end - i === 1 && (code === ZWJ || code === ZWNJ);
      const natural = lone && i > 0 && end < text.length && text.charCodeAt(i - 1) > 0x7f && text.charCodeAt(end) > 0x7f;
      if (!natural) {
        findings.push({ technique: 'zero-width', offset: i, length: end - i, excerpt: codePoints(text.slice(i, end)) });
      }
      i = end;
    } else if (isOverride(code)) {
      let end = i + 1;
      while (end < text.length && isOverride(text.charCodeAt(end))) end += 1;
      findings.push({ technique: 'bidi-override', offset: i, length: end - i, excerpt: codePoints(text.slice(i, end)) });
      i = end;
    } else if (isTagAt(text, i)) {
      let end = i + 2;
      while (end < text.length && isTagAt(text, end)) end += 2;
      // Subdivision flags (England, Scotland, ...) are a black flag followed by tag characters
      // and a cancel tag.
      const flag = i >= 2 && text.codePointAt(i - 2) === 0x1f3f4 && text.charCodeAt(end - 1) === TAG_LOW_END;
      if (!flag) {
        const decoded = Array.from(text.slice(i, end), (char) =>
          String.fromCharCode((char.codePointAt(0) ?? 0xe0020) - 0xe0000),
        ).join('');
        findings.push({ technique: 'tag-characters', offset: i, length: end - i, excerpt: clip(decoded) });
      }
      i = end;
    } else {
      i += 1;
    }
  }
  return findings;
}

function scanComments(text: string): Finding[] {
  const findings: Finding[] = [];
  let from = 0;
  for (;;) {
    const start = text.indexOf('<!--', from);
    if (start === -1) break;
    const close = text.indexOf('-->', start + 4);
    const end = close === -1 ? text.length : close + 3;
    findings.push({ technique: 'html-comment', offset: start, length: end - start, excerpt: clip(text.slice(start, end)) });
    if (close === -1) break;
    from = end;
  }
  return findings;
}

function rgb(colour: string): [number, number, number] | null {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(colour);
  if (short) return [short[1], short[2], short[3]].map((digit) => parseInt(`${digit}${digit}`, 16)) as [number, number, number];
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
  if (long) return [long[1], long[2], long[3]].map((pair) => parseInt(pair ?? '0', 16)) as [number, number, number];
  return null;
}

/** Close enough that the text cannot be read against the background. */
function indistinguishable(a: string, b: string): boolean {
  if (a.toLowerCase() === b.toLowerCase()) return true;
  const one = rgb(a);
  const two = rgb(b);
  if (one === null || two === null) return false;
  return one.every((channel, index) => Math.abs(channel - (two[index] ?? 0)) <= 16);
}

function scanColours(input: ExtractedText): Finding[] {
  const findings: Finding[] = [];
  for (const span of input.colours) {
    const covered = input.text.slice(span.start, span.end);
    if (covered.trim() === '') continue;
    // With no highlight the text sits on the page background, which is white in Jira's
    // default theme.
    if (indistinguishable(span.color, span.background ?? '#ffffff')) {
      findings.push({
        technique: 'invisible-colour',
        offset: span.start,
        length: span.end - span.start,
        excerpt: clip(covered),
      });
    }
  }
  return findings;
}

export function findHiddenText(input: ExtractedText): Finding[] {
  return withoutOverlaps([...scanCharacters(input.text), ...scanComments(input.text), ...scanColours(input)]);
}
