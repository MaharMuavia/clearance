import type { ReactNode } from 'react';
import { wordDiff } from './word-diff';
import type { Piece } from './word-diff';

/**
 * Before and after, side by side, with the words that change marked. Removed words are
 * struck through and added words underlined, so the difference does not depend on colour.
 * All text is rendered as text; nothing from an issue is ever treated as markup.
 */

function Side({ label, pieces, empty, mark }: { label: string; pieces: Piece[] | null; empty: string; mark: 'del' | 'ins' }) {
  const Mark = mark;
  let body: ReactNode;
  if (pieces === null) body = <span className="ck-muted">{empty}</span>;
  else body = pieces.map((piece, index) => (piece.changed && piece.text.trim() !== '' ? <Mark key={index}>{piece.text}</Mark> : <span key={index}>{piece.text}</span>));
  return (
    <div className="ck-diff-side">
      <div className="ck-label">{label}</div>
      <div className="ck-diff-text">{body}</div>
    </div>
  );
}

export function Diff({ before, after }: { before: string | null; after: string | null }) {
  const both = before !== null && after !== null ? wordDiff(before, after) : null;
  const plain = (text: string | null): Piece[] | null => (text === null ? null : [{ text, changed: false }]);
  return (
    <div className="ck-diff">
      <Side label="Now" pieces={both?.before ?? plain(before)} empty="Empty" mark="del" />
      <Side label="After approval" pieces={both?.after ?? plain(after)} empty="Empty" mark="ins" />
    </div>
  );
}
