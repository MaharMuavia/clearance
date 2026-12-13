import { invoke } from '@forge/bridge';

/**
 * The resolver calls this page makes, with the shapes the backend returns
 * (src/resolvers/views.ts, src/pipeline/decide-request.ts, src/pipeline/revert.ts).
 * The backend decides who may do what; nothing here grants anything.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export interface Refusal {
  ok: false;
  code: string;
  reason: string;
}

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

export interface ApprovalDetail extends ApprovalItem {
  inputs: { [key: string]: Json };
  before: { [key: string]: Json };
  hits: Array<{ signal: string; technique: string; source: string | null; excerpt: string }>;
  rule: string | null;
  decisionNote: string | null;
  failureReason: string | null;
  reversible: boolean;
  canDecide: boolean;
  board: BoardView;
}

/** The review board's advice (src/domain/board/brief.ts). Nothing on this page acts on it. */
export type Seat<T> = { ok: true; result: T; dropped: number } | { ok: false; reason: string };

export interface Brief {
  status: 'complete' | 'partial' | 'unavailable';
  model: string;
  examiners: {
    context: Seat<{ fit: string; findings: Array<{ code: string; issueKeys: string[]; note: string }>; confidence: number }>;
    injection: Seat<{ verdict: string; spans: Array<{ source: string; quote: string; technique: string }>; confidence: number }>;
    impact: Seat<{ blastRadius: string; affectedIssueKeys: string[]; findings: Array<{ code: string; note: string }>; confidence: number }>;
  } | null;
  arbiter:
    | { ok: true; recommendation: string; modelRecommendation: string; clamped: boolean; summary: string; keyRisks: string[]; questionsForApprover: string[] }
    | { ok: false; reason: string };
  usage: { inputTokens: number; outputTokens: number; calls: number; estimated: boolean };
  cost: { inputCredits: number; outputCredits: number; usd: number } | null;
  ms: number;
}

export type BoardView = { state: 'off' | 'queued' | 'running' | 'unavailable' } | { state: 'ready'; brief: Brief };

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

export type Filter = 'pending' | 'decided' | 'expired';

/**
 * The bridge wraps a result in `{ body, metadata }` only when a call asks for metadata.
 * These calls never do, so the result is the resolver's own return value.
 */
async function call<T>(name: string, payload?: { [key: string]: Json }): Promise<T> {
  return (await invoke(name, payload)) as T;
}

export const api = {
  whoAmI: () => call<Me | Refusal>('whoAmI'),
  listApprovals: (filter: Filter) => call<{ ok: true; items: ApprovalItem[] } | Refusal>('listApprovals', { filter }),
  getApproval: (requestId: string) => call<{ ok: true; request: ApprovalDetail } | Refusal>('getApproval', { requestId }),
  listChanges: () => call<{ ok: true; items: ChangeItem[] } | Refusal>('listChanges'),
  approve: (requestId: string, note: string) => call<Outcome>('approve', { requestId, note }),
  reject: (requestId: string, note: string) => call<Outcome>('reject', { requestId, note }),
  revert: (seq: number) => call<Outcome>('revert', { seq }),
};
