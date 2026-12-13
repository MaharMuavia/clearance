import { describe, expect, it } from 'vitest';
import { wordDiff } from '../static/ui-kit/src/word-diff';

const changed = (pieces: Array<{ text: string; changed: boolean }>): string[] => pieces.filter((piece) => piece.changed && piece.text.trim() !== '').map((piece) => piece.text.trim());
const whole = (pieces: Array<{ text: string }>): string => pieces.map((piece) => piece.text).join('');

describe('wordDiff', () => {
  it('marks only the words that differ', () => {
    const diff = wordDiff('Export stops on large files', 'Export stops on large files (urgent)');
    expect(changed(diff.before)).toEqual([]);
    expect(changed(diff.after)).toEqual(['(urgent)']);
  });

  it('marks a replaced word on both sides', () => {
    const diff = wordDiff('priority is High today', 'priority is Low today');
    expect(changed(diff.before)).toEqual(['High']);
    expect(changed(diff.after)).toEqual(['Low']);
  });

  it('puts each side back together exactly, spaces and line breaks included', () => {
    const before = 'one  two\nthree four';
    const after = 'one two\nthree  five six';
    const diff = wordDiff(before, after);
    expect(whole(diff.before)).toBe(before);
    expect(whole(diff.after)).toBe(after);
  });

  it('marks everything when nothing is shared', () => {
    const diff = wordDiff('alpha beta', 'gamma delta');
    expect(changed(diff.before).join(' ')).toBe('alpha beta');
    expect(changed(diff.after).join(' ')).toBe('gamma delta');
  });

  it('marks nothing when the texts are the same', () => {
    const diff = wordDiff('same text', 'same text');
    expect(diff.before.some((piece) => piece.changed)).toBe(false);
    expect(diff.after.some((piece) => piece.changed)).toBe(false);
  });

  it('shows very long texts plain instead of comparing them word by word', () => {
    const long = Array.from({ length: 600 }, (_, index) => `w${index}`).join(' ');
    const diff = wordDiff(long, `${long} more`);
    expect(diff.before).toEqual([{ text: long, changed: false }]);
    expect(diff.after).toEqual([{ text: `${long} more`, changed: false }]);
  });
});
