import type { Json } from './canonical';

/**
 * How an execution entry went. An execution entry is written for three different things: a
 * change that was made, a change Jira would not make, and the record of how a revert went.
 * They must not read the same way on a screen.
 */
export type Outcome = 'done' | 'failed' | 'revert-done' | 'revert-failed';

/** null for every entry that is not an execution. */
export function outcomeOf(event: string, detail: { readonly [key: string]: Json }): Outcome | null {
  if (event !== 'execution') return null;
  // An execution that does not say it worked did not work.
  const worked = detail.ok === true;
  if (detail.revert === true) return worked ? 'revert-done' : 'revert-failed';
  return worked ? 'done' : 'failed';
}
