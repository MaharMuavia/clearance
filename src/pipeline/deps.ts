import type { ChainCheckRepo } from '../db/chain-check-repo';
import type { BriefRepo } from '../db/brief-repo';
import type { LedgerRepo } from '../db/ledger-repo';
import type { PolicyRepo } from '../db/policy-repo';
import type { RequestRepo } from '../db/request-repo';
import type { SnapshotRepo } from '../db/snapshot-repo';
import type { Settings } from '../domain/settings';
import type { JiraGateway } from '../jira/gateway';

/** Everything the pipeline touches outside its own logic, so tests can replace all of it. */
export interface PipelineDeps {
  jira: JiraGateway;
  ledger: Pick<LedgerRepo, 'append' | 'countDecisionsSince' | 'get' | 'query' | 'decisionCounts' | 'verify' | 'hashAt'>;
  checks: Pick<ChainCheckRepo, 'latest' | 'record'>;
  /** The models Forge offers right now, with prices in credits per million tokens. Costs nothing. */
  models(): Promise<Array<{ model: string; status: string; inputCredits: number; outputCredits: number }>>;
  /** Seeds the default rules if the site has never had any. Resolves to how many were added. */
  seedDefaults(now: number): Promise<number>;
  policies: Pick<PolicyRepo, 'list' | 'touchMatched' | 'insert' | 'update' | 'remove'>;
  requests: Pick<
    RequestRepo,
    'insert' | 'get' | 'findPending' | 'listByRequester' | 'transition' | 'refreshTarget' | 'listOverdue' | 'listByStatus' | 'listByIssue'
  >;
  snapshots: Pick<SnapshotRepo, 'insert' | 'getByLedgerSeq' | 'listByLedgerSeqs' | 'listRecent' | 'markReverted' | 'unmarkReverted' | 'purgeBefore'>;
  briefs: BriefRepo;
  /** Whether this version ships the AI review board (domain/board/available.ts). When false, nothing may reach a model. */
  boardAvailable: boolean;
  /** The queue in front of the review board. Rejects when the event could not be queued. */
  board: { enqueue(requestId: string): Promise<void> };
  settings: { load(): Promise<Settings>; save(settings: Settings): Promise<void> };
  /** Epoch milliseconds. */
  now(): number;
  newId(): string;
  /** Resolves once the tables exist, creating them if the install trigger has not yet. */
  ready(): Promise<void>;
}

/** The user an invocation runs for. Always taken from the Forge context, never from inputs. */
export interface Caller {
  accountId: string;
}
