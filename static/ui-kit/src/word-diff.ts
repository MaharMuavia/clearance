/**
 * A word-level comparison of two short texts, for the before/after view. Pure: no DOM.
 */

export interface Piece {
  text: string;
  changed: boolean;
}

/** Words and the spaces between them, so the text can be put back together exactly. */
const tokens = (text: string): string[] => text.split(/(\s+)/).filter((token) => token !== '');

/** The largest diff worth computing word by word; beyond it the two texts are shown plain. */
const MAX_CELLS = 250_000;

export function wordDiff(before: string, after: string): { before: Piece[]; after: Piece[] } {
  const a = tokens(before);
  const b = tokens(after);
  if (a.length * b.length > MAX_CELLS) {
    return { before: [{ text: before, changed: false }], after: [{ text: after, changed: false }] };
  }
  // Longest common subsequence, filled from the end so it can be read from the start.
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] = a[i] === b[j] ? (table[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const left: Piece[] = [];
  const right: Piece[] = [];
  const push = (list: Piece[], text: string, changed: boolean): void => {
    const last = list.at(-1);
    if (last !== undefined && last.changed === changed) last.text += text;
    else list.push({ text, changed });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const x = a[i];
    const y = b[j];
    if (x !== undefined && y !== undefined && x === y) {
      push(left, x, false);
      push(right, y, false);
      i += 1;
      j += 1;
    } else if (y !== undefined && (x === undefined || (table[i * width + j + 1] ?? 0) >= (table[(i + 1) * width + j] ?? 0))) {
      push(right, y, true);
      j += 1;
    } else if (x !== undefined) {
      push(left, x, true);
      i += 1;
    }
  }
  return { before: left, after: right };
}
