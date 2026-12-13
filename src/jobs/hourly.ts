import { describeSqlError } from '../db/sql';
import { runHourly } from '../pipeline/expire';
import { liveDeps } from '../pipeline/live';
import { bootstrap } from './bootstrap';

/**
 * The hourly trigger: bring the schema up to date (minor deploys send no lifecycle event),
 * then expire held requests nobody decided and purge snapshots past their retention period.
 */
export async function hourlyHandler(): Promise<void> {
  try {
    const boot = await bootstrap();
    const kept = await runHourly(liveDeps);
    console.info(
      JSON.stringify({ job: 'hourly', status: 'ok', applied: boot.applied.length, seeded: boot.seeded, expired: kept.expired, purged: kept.purged }),
    );
  } catch (error) {
    console.error(JSON.stringify({ job: 'hourly', status: 'error', error: describeSqlError(error) }));
    throw error;
  }
}
