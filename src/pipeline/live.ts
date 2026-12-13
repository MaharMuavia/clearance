import { randomUUID } from 'node:crypto';
import { ledgerRepo } from '../db/ledger-repo';
import { policyRepo } from '../db/policy-repo';
import { requestRepo } from '../db/request-repo';
import { settingsStore } from '../db/settings-store';
import { snapshotRepo } from '../db/snapshot-repo';
import { forgeSql } from '../db/sql';
import { jiraClient } from '../jira/client';
import type { PipelineDeps } from './deps';

/** The real stores and the real Jira, for every handler that runs on Forge. */
export const liveDeps: PipelineDeps = {
  jira: jiraClient,
  ledger: ledgerRepo(forgeSql),
  policies: policyRepo(forgeSql),
  requests: requestRepo(forgeSql),
  snapshots: snapshotRepo(forgeSql),
  settings: settingsStore,
  now: () => Date.now(),
  newId: () => randomUUID(),
};
