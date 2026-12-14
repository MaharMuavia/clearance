/**
 * Reads a Jira list that comes a page at a time (`startAt`, `values`, `isLast`).
 *
 * `fetchPage` returns one page or a failure of the caller's own type, which is handed back
 * unchanged. Reading stops at the last page, at an empty page, or after `maxPages`, in which
 * case `complete` is false: the caller decides whether a partial list is acceptable.
 */
export type Page<T, F> = { ok: true; values: T[]; isLast: boolean } | { ok: false; failure: F };

export type Collected<T, F> = { ok: true; values: T[]; complete: boolean } | { ok: false; failure: F };

export async function collectPages<T, F>(fetchPage: (startAt: number) => Promise<Page<T, F>>, maxPages: number): Promise<Collected<T, F>> {
  const values: T[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchPage(values.length);
    if (!result.ok) return result;
    values.push(...result.values);
    if (result.isLast || result.values.length === 0) return { ok: true, values, complete: true };
  }
  return { ok: true, values, complete: false };
}
