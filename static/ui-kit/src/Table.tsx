import type { ReactNode } from 'react';

/** A ruled table: dense uppercase headers, hairlines between rows, no zebra, no cards. */
export function Table({ caption, head, children }: { caption: string; head: ReadonlyArray<{ label: string; numeric?: boolean }>; children: ReactNode }) {
  return (
    <div className="ck-table-wrap" tabIndex={0} role="region" aria-label={caption}>
      <table className="ck-table">
        <caption className="ck-sr">{caption}</caption>
        <thead>
          <tr>
            {head.map((column) => (
              <th key={column.label} scope="col" className={column.numeric === true ? 'num' : undefined}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
