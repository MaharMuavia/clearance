/**
 * The numbers on the Home page, worked out from grouped counts of ledger decisions.
 * Counts only: no row here carries issue content, and none is needed.
 */

export const DAY_MS = 86_400_000;

/** One group of decisions: how many, for which tool and caller, on which UTC day. */
export interface CountRow {
  tool: string | null;
  actor: string;
  decision: string | null;
  enforced: boolean;
  /** Days since the epoch, UTC. */
  day: number;
  n: number;
}

export interface Tally {
  cleared: number;
  held: number;
  refused: number;
  /** Holds and refusals that monitor mode recorded but did not apply. */
  notEnforced: number;
  total: number;
}

export interface Overview {
  /** The last 24 hours. */
  day: Tally;
  /** The last seven days. */
  week: Tally;
  /** Seven UTC days, oldest first. `day` is the start of the day in epoch milliseconds. */
  series: Array<Omit<Tally, 'total'> & { day: number }>;
  topTools: Array<{ name: string; n: number }>;
  topCallers: Array<{ accountId: string; n: number }>;
}

const TOP = 5;
const SERIES_DAYS = 7;

function add(tally: Omit<Tally, 'total'> & { total?: number }, row: CountRow): void {
  if (row.decision === 'cleared') tally.cleared += row.n;
  else if (!row.enforced) tally.notEnforced += row.n;
  else if (row.decision === 'held') tally.held += row.n;
  else if (row.decision === 'refused') tally.refused += row.n;
  else return;
  if (tally.total !== undefined) tally.total += row.n;
}

function tally(rows: readonly CountRow[]): Tally {
  const result: Tally = { cleared: 0, held: 0, refused: 0, notEnforced: 0, total: 0 };
  for (const row of rows) add(result, row);
  return result;
}

function top(rows: readonly CountRow[], key: (row: CountRow) => string | null): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const name = key(row);
    if (name !== null) counts.set(name, (counts.get(name) ?? 0) + row.n);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP);
}

/** `weekRows` cover the last seven days, `dayRows` the last 24 hours. */
export function summarise(weekRows: readonly CountRow[], dayRows: readonly CountRow[], now: number): Overview {
  const today = Math.floor(now / DAY_MS);
  const first = today - (SERIES_DAYS - 1);
  const inRange = weekRows.filter((row) => row.day >= first && row.day <= today);
  const series = Array.from({ length: SERIES_DAYS }, (_, index) => ({ day: (first + index) * DAY_MS, cleared: 0, held: 0, refused: 0, notEnforced: 0 }));
  for (const row of inRange) {
    const bucket = series[row.day - first];
    if (bucket !== undefined) add(bucket, row);
  }
  return {
    day: tally(dayRows),
    week: tally(inRange),
    series,
    topTools: top(inRange, (row) => row.tool).map(([name, n]) => ({ name, n })),
    topCallers: top(inRange, (row) => row.actor).map(([accountId, n]) => ({ accountId, n })),
  };
}
