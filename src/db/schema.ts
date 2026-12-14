/**
 * The database schema, as an ordered list of migrations. Rules:
 *
 * - A migration, once released, is never edited. A change is a new migration at the end.
 * - Every statement is idempotent (IF NOT EXISTS), one statement per migration.
 * - Indexes are declared inside CREATE TABLE. Forge SQL allows 25 DDL statements a minute per
 *   installation, and a first run that also created each index separately would come close.
 * - No foreign keys and no AUTO_INCREMENT (Forge SQL does not support the first and advises
 *   against the second). Ids are UUIDs; the ledger's `seq` is assigned by the app.
 * - Times are epoch milliseconds in BIGINT. JSON is stored as text so it reads back exactly
 *   as written, which the ledger hash depends on.
 */

const TABLE_NAME = /^[a-z][a-z0-9_]{0,40}$/;

/** The ledger table definition. The name is a parameter so a test can build the same table under another name. */
export function ledgerTableDdl(table: string): string {
  if (!TABLE_NAME.test(table)) throw new RangeError('invalid table name');
  return `CREATE TABLE IF NOT EXISTS ${table} (
    seq BIGINT NOT NULL PRIMARY KEY,
    ts BIGINT NOT NULL,
    event VARCHAR(32) NOT NULL,
    actor VARCHAR(128) NOT NULL,
    approver VARCHAR(128) NULL,
    agent_label VARCHAR(80) NULL,
    tool VARCHAR(64) NULL,
    target_project VARCHAR(32) NULL,
    target_issue VARCHAR(40) NULL,
    decision VARCHAR(16) NULL,
    enforced TINYINT(1) NOT NULL,
    rule_id VARCHAR(64) NULL,
    request_id VARCHAR(64) NULL,
    payload_hash CHAR(64) NULL,
    ref_seq BIGINT NULL,
    detail TEXT NOT NULL,
    prev_hash CHAR(64) NOT NULL,
    hash CHAR(64) NOT NULL,
    KEY idx_actor_ts (actor, ts),
    KEY idx_project_ts (target_project, ts),
    KEY idx_request (request_id)
  )`;
}

export interface Migration {
  name: string;
  statement: string;
}

/**
 * The table the newest migration creates. The schema guard reads from it to learn whether
 * an installation's tables are all there, so it must name the last table added below.
 */
export const NEWEST_TABLE = 'chain_checks';

export const MIGRATIONS: readonly Migration[] = [
  { name: 'v001_create_ledger', statement: ledgerTableDdl('ledger') },
  {
    name: 'v002_create_policies',
    statement: `CREATE TABLE IF NOT EXISTS policies (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      enabled TINYINT(1) NOT NULL,
      priority INT NOT NULL,
      effect VARCHAR(16) NOT NULL,
      reason VARCHAR(500) NOT NULL,
      match_json TEXT NOT NULL,
      rate_cap_max INT NULL,
      rate_cap_window_minutes INT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      updated_by VARCHAR(128) NOT NULL,
      last_matched_at BIGINT NULL
    )`,
  },
  {
    name: 'v003_create_requests',
    statement: `CREATE TABLE IF NOT EXISTS requests (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      status VARCHAR(16) NOT NULL,
      requester VARCHAR(128) NOT NULL,
      agent_label VARCHAR(80) NULL,
      tool VARCHAR(64) NOT NULL,
      project_key VARCHAR(32) NOT NULL,
      issue_key VARCHAR(40) NULL,
      inputs_json MEDIUMTEXT NOT NULL,
      payload_hash CHAR(64) NOT NULL,
      rule_id VARCHAR(64) NULL,
      reason VARCHAR(500) NOT NULL,
      hits_json MEDIUMTEXT NOT NULL,
      before_json MEDIUMTEXT NOT NULL,
      created_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL,
      decided_at BIGINT NULL,
      decided_by VARCHAR(128) NULL,
      decision_note VARCHAR(1000) NULL,
      executed_at BIGINT NULL,
      failure_reason VARCHAR(500) NULL,
      KEY idx_status_expiry (status, expires_at),
      KEY idx_issue (issue_key),
      KEY idx_idempotency (requester, payload_hash, status)
    )`,
  },
  {
    name: 'v004_create_briefs',
    statement: `CREATE TABLE IF NOT EXISTS briefs (
      request_id VARCHAR(64) NOT NULL PRIMARY KEY,
      status VARCHAR(16) NOT NULL,
      brief_json MEDIUMTEXT NOT NULL,
      model VARCHAR(64) NULL,
      input_tokens INT NOT NULL,
      output_tokens INT NOT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    )`,
  },
  {
    name: 'v005_create_snapshots',
    statement: `CREATE TABLE IF NOT EXISTS snapshots (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      ledger_seq BIGINT NOT NULL,
      request_id VARCHAR(64) NULL,
      tool VARCHAR(64) NOT NULL,
      issue_key VARCHAR(40) NOT NULL,
      before_json MEDIUMTEXT NOT NULL,
      after_json MEDIUMTEXT NOT NULL,
      created_at BIGINT NOT NULL,
      reverted_seq BIGINT NULL,
      KEY idx_ledger_seq (ledger_seq),
      KEY idx_created (created_at)
    )`,
  },
  {
    name: 'v006_create_chain_checks',
    statement: `CREATE TABLE IF NOT EXISTS chain_checks (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      ts BIGINT NOT NULL,
      kind VARCHAR(16) NOT NULL,
      ok TINYINT(1) NOT NULL,
      checked BIGINT NOT NULL,
      head_seq BIGINT NULL,
      head_hash CHAR(64) NULL,
      break_seq BIGINT NULL,
      break_reason VARCHAR(32) NULL,
      triggered_by VARCHAR(128) NOT NULL,
      KEY idx_kind_ts (kind, ts)
    )`,
  },
];
