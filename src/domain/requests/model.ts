import type { Hit } from '../detectors/scan';
import type { Json } from '../ledger/canonical';

/**
 * A held write waiting for a human. The lifecycle is
 *
 *   pending -> rejected | expired | approved, then approved -> executed | failed
 *
 * and every step out of a status is a single conditional update, so it can happen only once.
 */

export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'expired', 'executed', 'failed'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export interface HoldRequest {
  id: string;
  status: RequestStatus;
  /** Account id of the user on whose behalf the agent asked. The write will run as them. */
  requester: string;
  /** Self-reported by the calling agent. Unverified. */
  agentLabel: string | null;
  tool: string;
  projectKey: string;
  /** Null for a request to create an issue. */
  issueKey: string | null;
  /** The validated tool inputs, exactly as they will be executed. */
  inputs: { [key: string]: Json };
  /** sha256 of canonicalJSON({tool, inputs}), taken when the hold was created. */
  payloadHash: string;
  ruleId: string | null;
  reason: string;
  hits: Hit[];
  /** The fields this write touches, as they were when the hold was created. */
  before: { [key: string]: Json };
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
  decisionNote: string | null;
  executedAt: number | null;
  failureReason: string | null;
}
