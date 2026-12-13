import { invoke } from '@forge/bridge';
import type { BoardView, DayCounts } from '../../ui-kit/src';

/**
 * The resolver calls these pages make, with the shapes the backend returns
 * (src/resolvers/views.ts, src/resolvers/home.ts, src/pipeline/decide-request.ts,
 * src/pipeline/revert.ts). The backend decides who may do what; nothing here grants anything.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface Refusal {
  ok: false;
  code: string;
  reason: string;
}

/** Account id to display name. Best effort: an id with no entry is shown as the id. */
export type People = Record<string, string>;

export interface Me {
  ok: true;
  accountId: string;
  isAdmin: boolean;
  isApprover: boolean;
  mode: string;
  fourEyes: boolean;
  approversGroup: string | null;
}

export interface ApprovalItem {
  id: string;
  status: string;
  tool: string;
  projectKey: string;
  issueKey: string | null;
  requester: string;
  agentLabel: string | null;
  reason: string;
  signals: string[];
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
}

export interface FieldDiff {
  field: string;
  before: string | null;
  after: string | null;
}

export interface ApprovalDetail extends ApprovalItem {
  inputs: { [key: string]: Json };
  before: { [key: string]: Json };
  diff: FieldDiff[];
  hits: Array<{ signal: string; technique: string; source: string | null; excerpt: string }>;
  rule: string | null;
  decisionNote: string | null;
  failureReason: string | null;
  reversible: boolean;
  canDecide: boolean;
  board: BoardView;
}

export interface ChangeItem {
  seq: number;
  tool: string;
  issueKey: string;
  createdAt: number;
  requestId: string | null;
  reversible: boolean;
  reverted: boolean;
}

export interface Outcome {
  ok: boolean;
  code: string;
  reason: string;
  status?: string | null;
  changedFields?: string[];
  expected?: Json;
  current?: Json;
  ledger?: number[];
}

export interface Tally {
  cleared: number;
  held: number;
  refused: number;
  notEnforced: number;
  total: number;
}

export interface RecentEntry {
  seq: number;
  ts: number;
  event: string;
  tool: string | null;
  decision: string | null;
  enforced: boolean;
  actor: string;
  issue: string | null;
  project: string | null;
  refSeq: number | null;
  hash: string;
  prevHash: string;
  sample: boolean;
}

export interface Home {
  ok: true;
  setup: { rules: number; approversChosen: boolean; modeChosen: boolean; complete: boolean; approversGroup: string | null; mode: string };
  overview: {
    day: Tally;
    week: Tally;
    series: DayCounts[];
    topTools: Array<{ name: string; n: number }>;
    topCallers: Array<{ accountId: string; n: number }>;
  };
  pending: number;
  chain: { ok: boolean; at: number; checked: number; breakSeq: number | null } | null;
  recent: RecentEntry[];
  people: People;
}

export interface SetupOptions {
  ok: true;
  groups: string[];
  projects: Array<{ key: string; name: string }>;
}

export interface SampleResult {
  ok: true;
  code: string;
  issues: string[];
  calls: Array<{ tool: string; issueKey: string; status: string; requestId: string | null }>;
}

export type SetupStep = { step: 'rules' } | { step: 'approvers'; group: string | null } | { step: 'mode'; mode: 'enforce' | 'monitor' };

export type Filter = 'pending' | 'decided' | 'expired';

/** The agent label on calls the sample scenario makes (src/resolvers/home.ts). */
export const SAMPLE_LABEL = 'Sample scenario';

/**
 * The bridge wraps a result in `{ body, metadata }` only when a call asks for metadata.
 * These calls never do, so the result is the resolver's own return value.
 */
async function call<T>(name: string, payload?: { [key: string]: Json }): Promise<T> {
  return (await invoke(name, payload)) as T;
}

export const api = {
  whoAmI: () => call<Me | Refusal>('whoAmI'),
  getHome: () => call<Home | Refusal>('getHome'),
  setupOptions: () => call<SetupOptions | Refusal>('setupOptions'),
  setupStep: (step: SetupStep) => call<{ ok: true; code: string } | Refusal>('setupStep', step),
  createSample: (projectKey: string) => call<SampleResult | Refusal>('createSample', { projectKey }),
  listApprovals: (filter: Filter) => call<{ ok: true; items: ApprovalItem[]; people: People } | Refusal>('listApprovals', { filter }),
  getApproval: (requestId: string) => call<{ ok: true; request: ApprovalDetail; people: People } | Refusal>('getApproval', { requestId }),
  listMine: () => call<{ ok: true; items: ApprovalItem[] } | Refusal>('listMine'),
  listChanges: () => call<{ ok: true; items: ChangeItem[] } | Refusal>('listChanges'),
  approve: (requestId: string, note: string) => call<Outcome>('approve', { requestId, note }),
  reject: (requestId: string, note: string) => call<Outcome>('reject', { requestId, note }),
  revert: (seq: number) => call<Outcome>('revert', { seq }),
};
