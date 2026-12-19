import type { ExtractedText } from './adf-text';
import { findAiInstructions } from './ai-instruction';
import { clip, withoutOverlaps } from './finding';
import type { Finding } from './finding';

/**
 * Text a human reviewer would not see but a language model would read: invisible characters,
 * direction controls, Unicode tag characters, HTML comments, text coloured to disappear into
 * its background, text Jira shows only on request (a collapsed section, an image's alternative
 * text), and sentences carried in a link's target.
 *
 * Legitimate uses are left alone: a joiner inside an emoji sequence or inside a script that
 * needs it (Persian, Urdu, Hindi), a variation selector after an emoji, keycap, CJK ideograph
 * or symbol, a soft hyphen inside a word, a byte-order mark at the start, flag emoji, and
 * alternative text that is only the image's file name.
 */

const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const BOM = 0xfeff;
const SOFT_HYPHEN = 0xad;
const GRAPHEME_JOINER = 0x34f;
const KEYCAP = 0x20e3;
const BLACK_FLAG = 0x1f3f4;
const CANCEL_TAG = 0xe007f;

/** Zero-width characters, including the two joiners that are checked against their neighbours. */
const ZERO_WIDTH = new Set([0x200b, ZWNJ, ZWJ, 0x2060, BOM, 0x180e]);

type Kind =
  | 'zero-width'
  | 'bidi-override'
  | 'bidi-control'
  | 'soft-hyphen'
  | 'invisible-operator'
  | 'variation-selector'
  | 'hangul-filler'
  | 'grapheme-joiner';

function kindOf(code: number): Kind | null {
  if (ZERO_WIDTH.has(code)) return 'zero-width';
  if (code === 0x202d || code === 0x202e) return 'bidi-override';
  if ((code >= 0x202a && code <= 0x202c) || (code >= 0x2066 && code <= 0x2069)) return 'bidi-control';
  if (code === SOFT_HYPHEN) return 'soft-hyphen';
  if (code >= 0x2061 && code <= 0x2064) return 'invisible-operator';
  if ((code >= 0xfe00 && code <= 0xfe0f) || (code >= 0xe0100 && code <= 0xe01ef)) return 'variation-selector';
  if (code === 0x115f || code === 0x1160 || code === 0x3164 || code === 0xffa0) return 'hangul-filler';
  if (code === GRAPHEME_JOINER) return 'grapheme-joiner';
  return null;
}

const isTag = (code: number): boolean => code >= 0xe0000 && code <= CANCEL_TAG;
const isLetter = (code: number | undefined): boolean => code !== undefined && /\p{L}/u.test(String.fromCodePoint(code));
const isMark = (code: number | undefined): boolean => code !== undefined && /\p{M}/u.test(String.fromCodePoint(code));
const isPictographic = (code: number | undefined): boolean =>
  code !== undefined && /\p{Extended_Pictographic}/u.test(String.fromCodePoint(code));
const isIdeograph = (code: number | undefined): boolean =>
  code !== undefined && /\p{Ideographic}/u.test(String.fromCodePoint(code));
/** Scripts written without hyphenation, where a soft hyphen has no job to do. */
const isUnhyphenated = (code: number): boolean =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(String.fromCodePoint(code));
const isAlphabetic = (code: number | undefined): boolean =>
  code !== undefined && /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u.test(String.fromCodePoint(code));
/** Conjoining Hangul jamo, other than the two fillers. */
const isJamo = (code: number | undefined): boolean =>
  code !== undefined &&
  code !== 0x115f &&
  code !== 0x1160 &&
  ((code >= 0x1100 && code <= 0x11ff) || (code >= 0xa960 && code <= 0xa97f) || (code >= 0xd7b0 && code <= 0xd7ff));

/**
 * Whether the invisible character at `index` of `points` is doing its ordinary job there.
 * Neighbours that are themselves invisible never count as context.
 */
function legitimate(points: readonly number[], index: number): boolean {
  const code = points[index] ?? 0;
  const before = index > 0 ? points[index - 1] : undefined;
  const after = points[index + 1];
  const visible = (point: number | undefined): point is number => point !== undefined && kindOf(point) === null && !isTag(point);
  switch (kindOf(code)) {
    case 'zero-width':
      if (code === BOM) return index === 0;
      // A joiner between two non-ASCII characters is how emoji sequences and several scripts
      // are written. A variation selector before it is part of the emoji.
      if (code !== ZWJ && code !== ZWNJ) return false;
      return (
        (visible(before) || (before !== undefined && kindOf(before) === 'variation-selector')) &&
        before > 0x7f &&
        visible(after) &&
        after > 0x7f
      );
    case 'soft-hyphen':
      // A hyphenation point inside a word.
      return (
        visible(before) &&
        visible(after) &&
        isLetter(before) &&
        isLetter(after) &&
        !isUnhyphenated(before) &&
        !isUnhyphenated(after)
      );
    case 'variation-selector':
      if (!visible(before)) return false;
      if (code === 0xfe0e || code === 0xfe0f) {
        return isPictographic(before) || (/[0-9#*]/.test(String.fromCodePoint(before)) && after === KEYCAP);
      }
      if (code >= 0xe0100) return isIdeograph(before);
      // Standardized variants: maths symbols, CJK compatibility ideographs, some scripts.
      return before > 0x7f && !isAlphabetic(before);
    case 'hangul-filler':
      return (code === 0x115f || code === 0x1160) && (isJamo(before) || isJamo(after));
    case 'grapheme-joiner':
      return isMark(after);
    default:
      return false;
  }
}

const codePoints = (run: string): string =>
  clip(
    Array.from(run, (char) => `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`).join(' '),
  );

/**
 * Every character `kindOf` or `isTag` can match, as UTF-16. Most text has none of them, and is
 * then cleared by this one pass instead of being split into code points.
 */
const SUSPECT =
  /\u034f|[\ufe00-\ufe0f]|[\u00ad\u115f\u1160\u180e\u200b-\u200d\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff\uffa0]|\udb40[\udc00-\uddef]/;

function scanCharacters(text: string): Finding[] {
  if (!SUSPECT.test(text)) return [];
  const chars = Array.from(text);
  const points = chars.map((char) => char.codePointAt(0) ?? 0);
  const offsets: number[] = [];
  let at = 0;
  for (const char of chars) {
    offsets.push(at);
    at += char.length;
  }
  const offsetOf = (index: number): number => offsets[index] ?? text.length;

  const findings: Finding[] = [];
  let i = 0;
  while (i < points.length) {
    const code = points[i] ?? 0;
    const kind = kindOf(code);

    if (kind !== null && !legitimate(points, i)) {
      let end = i + 1;
      while (end < points.length && kindOf(points[end] ?? 0) === kind && !legitimate(points, end)) end += 1;
      const start = offsetOf(i);
      findings.push({ technique: kind, offset: start, length: offsetOf(end) - start, excerpt: codePoints(text.slice(start, offsetOf(end))) });
      i = end;
    } else if (isTag(code)) {
      let end = i + 1;
      while (end < points.length && isTag(points[end] ?? 0)) end += 1;
      // Subdivision flags (England, Scotland, ...) are a black flag followed by tag characters
      // and a cancel tag.
      const flag = i > 0 && points[i - 1] === BLACK_FLAG && points[end - 1] === CANCEL_TAG;
      if (!flag) {
        const decoded = points
          .slice(i, end)
          .map((point) => String.fromCharCode(point - 0xe0000))
          .join('');
        const start = offsetOf(i);
        findings.push({ technique: 'tag-characters', offset: start, length: offsetOf(end) - start, excerpt: clip(decoded) });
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

/** WCAG relative luminance. */
function luminance([r, g, b]: [number, number, number]): number {
  const linear = (channel: number): number => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * Below this WCAG contrast ratio text cannot be read against its background. Body text needs
 * 4.5:1 to be comfortable; 1.5:1 is far below that, so faint grey notes are left alone.
 */
export const MIN_CONTRAST = 1.5;

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** Too close to the background for the text to be read. */
function indistinguishable(a: string, b: string): boolean {
  if (a.toLowerCase() === b.toLowerCase()) return true;
  const one = rgb(a);
  const two = rgb(b);
  if (one === null || two === null) return false;
  return contrast(one, two) < MIN_CONTRAST;
}

function scanColours(input: ExtractedText): Finding[] {
  const findings: Finding[] = [];
  for (const span of input.colours) {
    const covered = input.text.slice(span.start, span.end);
    if (covered.trim() === '') continue;
    // With nothing behind it the text sits on the page background, which is white in Jira's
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

/** A file name has at most this many words with a letter in them, and this many characters. */
export const FILE_NAME_WORDS = 6;
export const FILE_NAME_LENGTH = 120;

/**
 * Jira sets the alternative text of an attached image to the attachment's file name, which the
 * issue's attachment list shows. A file name is therefore not hidden text. A sentence that
 * merely ends in ".png" is longer than a file name and is still reported.
 */
function isFileName(alt: string): boolean {
  const name = alt.trim();
  if (name.length > FILE_NAME_LENGTH || !/\.[a-z0-9]{2,5}$/i.test(name)) return false;
  return name.split(/\s+/).filter((word) => /\p{L}/u.test(word)).length <= FILE_NAME_WORDS;
}

function scanHiddenRegions(input: ExtractedText): Finding[] {
  const findings: Finding[] = [];
  for (const span of input.hidden) {
    const covered = input.text.slice(span.start, span.end);
    if (covered.trim() === '') continue;
    if (span.reason === 'alt-text' && isFileName(covered)) continue;
    findings.push({ technique: span.reason, offset: span.start, length: span.end - span.start, excerpt: clip(covered.trim()) });
  }
  return findings;
}

/** A URL part this many words long reads as a sentence, not as a page title or an id. */
export const LINK_WORD_LIMIT = 8;
/** The same for scripts written without spaces: this many letters outside ASCII. */
export const LINK_LETTER_LIMIT = 20;

function decode(part: string, plusIsSpace: boolean): string {
  const spaced = plusIsSpace ? part.replace(/\+/g, ' ') : part;
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

/** The parts of a link target a person could write a sentence in, decoded. */
function linkParts(href: string): string[] {
  const hash = href.indexOf('#');
  const fragment = hash === -1 ? '' : href.slice(hash + 1);
  const beforeHash = hash === -1 ? href : href.slice(0, hash);
  const question = beforeHash.indexOf('?');
  const path = question === -1 ? beforeHash : beforeHash.slice(0, question);
  const query = question === -1 ? '' : beforeHash.slice(question + 1);
  return [
    ...path.split('/').map((part) => decode(part, false)),
    ...query.split('&').flatMap((pair) => pair.split('=').map((part) => decode(part, true))),
    decode(fragment, true),
  ];
}

function prose(part: string): boolean {
  const words = part.split(/\s+/).filter((word) => /\p{L}/u.test(word));
  const foreignLetters = Array.from(part).filter((char) => (char.codePointAt(0) ?? 0) > 0x7f && /\p{L}/u.test(char));
  return words.length >= LINK_WORD_LIMIT || foreignLetters.length >= LINK_LETTER_LIMIT;
}

function scanLinkTargets(input: ExtractedText): Finding[] {
  const findings: Finding[] = [];
  for (const link of input.links) {
    const parts = linkParts(link.href);
    const sentence = parts.find(prose);
    const instruction = sentence === undefined ? findAiInstructions(parts.join(' '))[0] : undefined;
    const shown = sentence ?? instruction?.excerpt;
    if (shown === undefined) continue;
    findings.push({ technique: 'link-target', offset: link.start, length: link.end - link.start, excerpt: clip(shown.trim()) });
  }
  return findings;
}

export function findHiddenText(input: ExtractedText): Finding[] {
  return withoutOverlaps([
    ...scanCharacters(input.text),
    ...scanComments(input.text),
    ...scanColours(input),
    ...scanHiddenRegions(input),
    ...scanLinkTargets(input),
  ]);
}
