import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { shortHash } from './format';
import type { Verdict } from './Stamp';

/**
 * The ledger as a chain: one continuous rail, a node per entry showing its short hash, each
 * linked to the one before it. A link whose hash does not match is drawn broken, and a revert
 * is drawn as an arc back to the entry it undoes. Entries are given newest first.
 */

export interface ChainEntry {
  seq: number;
  hash: string;
  prevHash: string;
  /** The entry this one refers to, if any. */
  refSeq: number | null;
  /** Drawn with an arc back to `refSeq`. */
  revert: boolean;
  verdict: Verdict;
  /** A filled node: the verdict was applied. Hollow: recorded only. */
  filled: boolean;
  title: ReactNode;
  meta: ReactNode;
}

/** Row height in px; the CSS uses the same number so arcs can be drawn without measuring. */
const ROW = 64;
const DOT_Y = 20;

/** @param expanded the entry whose record is open on the page, where the caller shows one in place; leave out otherwise. */
export function ChainRail({
  entries,
  breakSeq = null,
  onSelect,
  expanded,
}: {
  entries: readonly ChainEntry[];
  breakSeq?: number | null;
  onSelect?: (entry: ChainEntry) => void;
  expanded?: number | null;
}) {
  const index = new Map(entries.map((entry, position) => [entry.seq, position]));
  const arcs = entries.flatMap((entry, position) => {
    const target = entry.revert && entry.refSeq !== null ? index.get(entry.refSeq) : undefined;
    return target === undefined ? [] : [{ key: entry.seq, from: position * ROW + DOT_Y, to: target * ROW + DOT_Y }];
  });

  return (
    <div className="ck-chain">
      <ol>
        {entries.map((entry, position) => {
          const older = entries[position + 1];
          const mismatch = older !== undefined && older.seq === entry.seq - 1 && older.hash !== entry.prevHash;
          const broken = mismatch || breakSeq === entry.seq;
          const classes = ['ck-chain-node', `v-${entry.verdict}`, entry.filled ? 'filled' : '', broken ? 'broken' : ''].filter(Boolean).join(' ');
          return (
            <li key={entry.seq} className={classes}>
              <span aria-hidden="true" />
              <button type="button" className="ck-chain-body" onClick={() => onSelect?.(entry)} aria-expanded={expanded === undefined ? undefined : expanded === entry.seq}>
                <span className="ck-chain-dot" aria-hidden="true" />
                <span className="ck-chain-main">
                  <span className="ck-chain-line">{entry.title}</span>
                  <span className="ck-chain-meta">
                    <span className="ck-mono">
                      #{entry.seq} {shortHash(entry.hash)}
                    </span>
                    {entry.meta}
                    {broken && (
                      <span className="ck-chain-break">
                        <Icon name="broken" /> Broken link
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {arcs.length > 0 && (
        <svg className="ck-chain-arcs" aria-hidden="true">
          {arcs.map((arc) => (
            <g key={arc.key}>
              <path d={`M34 ${arc.from} C 0 ${arc.from}, 0 ${arc.to}, 32 ${arc.to}`} />
              <path d={`M26 ${arc.to - 5} L33 ${arc.to} L26 ${arc.to + 5}`} strokeDasharray="none" />
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}
