/** Small formatters shared by every screen. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const when = (ts: number | null): string => (ts === null ? '' : new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }));

/** "5 min", "3 h", "2 d": a length of time, rounded down. */
export function span(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < MINUTE) return 'under a minute';
  if (abs < HOUR) return `${Math.floor(abs / MINUTE)} min`;
  if (abs < DAY) return `${Math.floor(abs / HOUR)} h`;
  return `${Math.floor(abs / DAY)} d`;
}

export const ago = (ts: number, now: number): string => `${span(now - ts)} ago`;

export const shortHash = (hash: string): string => hash.slice(0, 10);

export const shortId = (id: string): string => (id.length > 12 ? `${id.slice(0, 8)}\u{2026}` : id);

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A tool key as words: "update-field" becomes "Update field". */
export function toolName(tool: string | null): string {
  if (tool === null) return 'Site change';
  const words = tool.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
