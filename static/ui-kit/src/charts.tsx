/**
 * Charts drawn by hand as SVG. Each has a text alternative, and no series is told apart by
 * colour alone: the legend names them, and unenforced verdicts are outlined, not filled.
 */

export interface DayCounts {
  /** Start of the day, epoch milliseconds, UTC. */
  day: number;
  cleared: number;
  held: number;
  refused: number;
  notEnforced: number;
}

const SERIES = [
  { key: 'cleared', label: 'Cleared', className: 'bar-cleared' },
  { key: 'held', label: 'Held', className: 'bar-held' },
  { key: 'refused', label: 'Refused', className: 'bar-refused' },
  { key: 'notEnforced', label: 'Not enforced', className: 'bar-not-enforced' },
] as const;

const weekday = (ts: number): string => new Date(ts).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });

/** Seven days of verdicts as stacked bars. */
export function VerdictBars({ series }: { series: readonly DayCounts[] }) {
  const W = 560;
  const H = 180;
  const left = 28;
  const bottom = 22;
  const top = 8;
  const plot = H - bottom - top;
  const totals = series.map((day) => day.cleared + day.held + day.refused + day.notEnforced);
  const max = Math.max(4, ...totals);
  const step = (W - left) / Math.max(1, series.length);
  const bar = Math.min(40, step * 0.56);
  const y = (value: number): number => top + plot - (value / max) * plot;
  // The bars are told apart by colour, so the same split is given in words.
  const summary = series
    .map((day, index) => {
      const total = totals[index] ?? 0;
      if (total === 0) return `${weekday(day.day)}: none`;
      const parts = [`${day.cleared} cleared`, `${day.held} held`, `${day.refused} refused`];
      if (day.notEnforced > 0) parts.push(`${day.notEnforced} not enforced`);
      return `${weekday(day.day)}: ${total} (${parts.join(', ')})`;
    })
    .join('; ');

  return (
    <figure className="ck-stack sm">
      <svg className="ck-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Decisions per day, last seven days. ${summary}.`}>
        {[0.5, 1].map((fraction) => (
          <g key={fraction}>
            <line className="grid" x1={left} x2={W} y1={y(max * fraction)} y2={y(max * fraction)} />
            <text x={left - 6} y={y(max * fraction) + 4} textAnchor="end">
              {Math.round(max * fraction)}
            </text>
          </g>
        ))}
        {series.map((day, index) => {
          const x = left + index * step + (step - bar) / 2;
          let base = 0;
          return (
            <g key={day.day}>
              {SERIES.map((part) => {
                const value = day[part.key];
                if (value === 0) return null;
                const from = y(base + value);
                const height = y(base) - from;
                base += value;
                return <rect key={part.key} className={part.className} x={x} y={from} width={bar} height={Math.max(1, height - 1)} />;
              })}
              <text x={x + bar / 2} y={H - 6} textAnchor="middle">
                {weekday(day.day)}
              </text>
            </g>
          );
        })}
        <line className="axis" x1={left} x2={W} y1={top + plot} y2={top + plot} />
      </svg>
      <figcaption className="ck-legend">
        <span className="v-cleared">
          <i />
          Cleared
        </span>
        <span className="v-held">
          <i />
          Held
        </span>
        <span className="v-refused">
          <i />
          Refused
        </span>
        <span>
          <i className="dashed" />
          Not enforced (monitor mode)
        </span>
      </figcaption>
    </figure>
  );
}

/** A ranked list with a bar behind each count. */
export function RankBars({ rows, label, mono = false }: { rows: ReadonlyArray<{ name: string; n: number }>; label: string; mono?: boolean }) {
  const max = Math.max(1, ...rows.map((row) => row.n));
  return (
    <ol className="ck-rank" aria-label={label}>
      {rows.map((row) => (
        <li key={row.name}>
          <span className={mono ? 'ck-mono' : undefined}>{row.name}</span>
          <svg className="ck-chart" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
            <rect className="track" x="0" y="2.5" width="100" height="1" />
            <rect className="bar-ink" x="0" y="0" width={(row.n / max) * 100} height="6" />
          </svg>
          <span className="ck-mono">{row.n}</span>
        </li>
      ))}
    </ol>
  );
}
