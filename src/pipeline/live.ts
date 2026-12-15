import { randomUUID } from 'node:crypto';
import { Queue } from '@forge/events';
import { chainCheckRepo } from '../db/chain-check-repo';
import { briefRepo } from '../db/brief-repo';
import { ledgerRepo } from '../db/ledger-repo';
import { policyRepo } from '../db/policy-repo';
import { requestRepo } from '../db/request-repo';
import { settingsStore } from '../db/settings-store';
import { snapshotRepo } from '../db/snapshot-repo';
import { forgeSql } from '../db/sql';
import { ensureSchema, seedDefaultRules } from '../jobs/bootstrap';
import { jiraClient } from '../jira/client';
import { BOARD_AVAILABLE } from '../domain/board/available';
import type { PipelineDeps } from './deps';

/** The queue declared in manifest.yml for the review board's consumer. */
export const BOARD_QUEUE = 'review-board';

/** The real stores and the real Jira, for every handler that runs on Forge. */
export const liveDeps: PipelineDeps = {
  jira: jiraClient,
  ledger: ledgerRepo(forgeSql),
  policies: policyRepo(forgeSql),
  requests: requestRepo(forgeSql),
  snapshots: snapshotRepo(forgeSql),
  checks: chainCheckRepo(forgeSql),
  boardAvailable: BOARD_AVAILABLE,
  // No model is offered while the board is not shipped, so the Forge LLM SDK is not even bundled.
  models: async () => [],
  seedDefaults: (now) => seedDefaultRules(forgeSql, now),
  briefs: briefRepo(forgeSql),
  board: {
    async enqueue(requestId) {
      // The event carries the id and nothing else; the consumer reads the request itself.
      await new Queue({ key: BOARD_QUEUE }).push({ body: { requestId } });
    },
  },
  settings: settingsStore,
  ready: ensureSchema,
  now: () => Date.now(),
  newId: () => randomUUID(),
};
