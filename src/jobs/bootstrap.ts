import { migrationRunner } from '@forge/sql';
import { ledgerRepo } from '../db/ledger-repo';
import { policyRepo } from '../db/policy-repo';
import { schemaGuard } from '../db/ready';
import { MIGRATIONS, NEWEST_TABLE } from '../db/schema';
import { describeSqlError, forgeSql } from '../db/sql';
import type { SqlPort } from '../db/sql';
import { defaultRules } from '../domain/policy/defaults';

/**
 * Brings an installation's database up to date and gives a new installation its starting
 * rules. Safe to run at any time and from several invocations at once: migrations are
 * idempotent and recorded by name, and the default rules use fixed ids, so a second writer
 * cannot insert them twice.
 *
 * Runs on install, on major upgrade, and hourly (minor deploys send no lifecycle event).
 */

export const SYSTEM_ACTOR = 'system';

/** The only place the migration runner is invoked. */
export async function runMigrations(): Promise<string[]> {
  for (const migration of MIGRATIONS) migrationRunner.enqueue(migration.name, migration.statement);
  return migrationRunner.run();
}

/**
 * Seeds the default rules once. The ledger remembers that it happened, so an admin who
 * later deletes every rule does not get them back.
 */
export async function seedDefaultRules(db: SqlPort, now: number): Promise<number> {
  const policies = policyRepo(db);
  const ledger = ledgerRepo(db);
  if ((await policies.count()) > 0) return 0;
  if ((await ledger.query({ event: 'policy-change' }, 1)).length > 0) return 0;

  let next = 0;
  const rules = defaultRules(() => `default-${String((next += 1)).padStart(2, '0')}`);
  let inserted = 0;
  for (const rule of rules) {
    if (await policies.insert(rule, SYSTEM_ACTOR, now)) inserted += 1;
  }
  if (inserted > 0) {
    await ledger.append({
      ts: now,
      event: 'policy-change',
      actor: SYSTEM_ACTOR,
      approver: null,
      agentLabel: null,
      tool: null,
      target: { project: null, issue: null },
      decision: null,
      enforced: true,
      ruleId: null,
      requestId: null,
      payloadHash: null,
      refSeq: null,
      detail: { action: 'seed-defaults', rules: inserted },
    });
  }
  return inserted;
}

export async function bootstrap(db: SqlPort = forgeSql): Promise<{ applied: string[]; seeded: number }> {
  const applied = await runMigrations();
  const seeded = await seedDefaultRules(db, Date.now());
  return { applied, seeded };
}

/**
 * Called at the start of every resolver and tool call. Creates the tables and the default
 * rules if the install trigger has not got to them yet; otherwise it costs one small read
 * the first time a process is used and nothing after that.
 */
export const ensureSchema = schemaGuard(
  () => forgeSql.select(`SELECT 1 FROM ${NEWEST_TABLE} LIMIT 1`),
  () => bootstrap(),
);

/** Handler for the lifecycle and hourly triggers. */
export async function bootstrapHandler(): Promise<void> {
  try {
    const result = await bootstrap();
    console.info(JSON.stringify({ job: 'bootstrap', status: 'ok', applied: result.applied.length, seeded: result.seeded }));
  } catch (error) {
    console.error(JSON.stringify({ job: 'bootstrap', status: 'error', error: describeSqlError(error) }));
    throw error;
  }
}
