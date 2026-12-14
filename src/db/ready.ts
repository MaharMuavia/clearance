/**
 * Makes sure the tables exist before the first statement of a process.
 *
 * The install trigger creates the tables, but it runs beside the installation, not before
 * it: on a new site a person can open the app, or an agent can call a tool, a few seconds
 * before that trigger has finished. Without this, their first click would be an error and
 * the next chance to create the tables would be the hourly job.
 *
 * `probe` is one cheap read that fails when the newest table is missing. `prepare` creates
 * whatever is missing; it must be safe to run beside the install trigger. The answer is kept
 * for the life of the process, so a warm function pays nothing. A failed `prepare` fails the
 * call and is tried again on the next one.
 */
export function schemaGuard(probe: () => Promise<unknown>, prepare: () => Promise<unknown>): () => Promise<void> {
  let ready: Promise<void> | null = null;
  return () => {
    ready ??= probe()
      .catch(() => prepare())
      .then(
        () => undefined,
        (error: unknown) => {
          ready = null;
          throw error;
        },
      );
    return ready;
  };
}
