/**
 * How far back a ledger question looks, from text a language model supplied: a number of
 * days or hours ("7d", "36h"), or a date ("2026-12-01"). Nothing at all means seven days.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
export const DEFAULT_SINCE_DAYS = 7;

export type Since = { ok: true; since: number } | { ok: false; error: string };

const HELP = 'Use a number of days or hours such as 7d or 24h, or a date such as 2026-12-01.';

export function parseSince(text: string | undefined, now: number): Since {
  const value = (text ?? '').trim().toLowerCase();
  if (value === '') return { ok: true, since: now - DEFAULT_SINCE_DAYS * DAY_MS };

  const relative = /^(\d{1,4})\s*(d|day|days|h|hour|hours)$/.exec(value);
  if (relative !== null) {
    const amount = Number(relative[1]);
    if (amount < 1) return { ok: false, error: `"since" must go back at least one hour. ${HELP}` };
    const unit = relative[2]?.startsWith('d') === true ? DAY_MS : HOUR_MS;
    return { ok: true, since: now - amount * unit };
  }

  if (/^\d{4}-\d{2}-\d{2}(t[\d:.]+(z|[+-]\d{2}:?\d{2})?)?$/.test(value)) {
    const parsed = Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value.toUpperCase());
    if (Number.isFinite(parsed)) {
      if (parsed > now) return { ok: false, error: '"since" is in the future.' };
      return { ok: true, since: parsed };
    }
  }
  return { ok: false, error: `"since" could not be read. ${HELP}` };
}
