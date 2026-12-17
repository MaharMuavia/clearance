import { invoke } from '@forge/bridge';
import type { BoardView, DayCounts } from '../../ui-kit/src';

/**
 * The resolver calls these pages make, with the shapes the backend returns
 * (src/resolvers/*.ts, src/pipeline/decide-request.ts, src/pipeline/revert.ts,
 * src/pipeline/dry-run.ts, src/pipeline/ledger-view.ts). The backend decides who may do what; nothing here grants anything.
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
  /** Sent back with Approve: the fingerprint of what this page shows. */
  reviewHash: string;
  /** Null when this version does not ship the review board. */
  board: BoardView | null;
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
  outcome: ExecOutcome | null;
  hash: string;
  prevHash: string;
  sample: boolean;
}

/** How an execution entry went. null on every other entry. */
export type ExecOutcome = 'done' | 'failed' | 'revert-done' | 'revert-failed';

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

/* ---------- Ledger ---------- */

export interface EntryView {
  seq: number;
  ts: number;
  event: string;
  actor: string;
  approver: string | null;
  agentLabel: string | null;
  tool: string | null;
  project: string | null;
  issue: string | null;
  decision: string | null;
  enforced: boolean;
  ruleId: string | null;
  rule: string | null;
  requestId: string | null;
  payloadHash: string | null;
  refSeq: number | null;
  detail: { [key: string]: Json };
  outcome: ExecOutcome | null;
  prevHash: string;
  hash: string;
  sample: boolean;
  revert: 'available' | 'reverted' | 'none';
}

export interface LedgerFilters {
  project?: string;
  actor?: string;
  tool?: string;
  decision?: string;
  from?: number;
  to?: number;
}

export interface LedgerMeta {
  ok: true;
  scope: 'all' | 'projects';
  projects: Array<{ key: string; name: string }>;
  canVerify: boolean;
  lastCheck: { ok: boolean; at: number; checked: number; breakSeq: number | null } | null;
}

export interface LedgerPage {
  ok: true;
  entries: EntryView[];
  next: number | null;
  people: People;
}

export interface Checkpoint {
  seq: number;
  hash: string;
  ts: number;
}

export interface VerifyView {
  ok: true;
  code: 'INTACT' | 'BROKEN';
  checked: number;
  break: { seq: number; reason: string } | null;
  checkpoint: Checkpoint | null;
  at: number;
}

export interface CheckpointView {
  ok: true;
  code: 'MATCH' | 'MISMATCH' | 'MISSING';
  seq: number;
  ts: number;
}

/* ---------- Rules ---------- */

export type Effect = 'allow' | 'hold' | 'refuse';

export interface RuleMatch {
  tools: string[];
  projects: string[];
  issueTypes: string[];
  actorGroups: string[];
  targetStatuses: string[];
  targetStatusCategories: string[];
  fields: string[];
  signals: string[];
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  match: RuleMatch;
  effect: Effect;
  reason: string;
  rateCap: { max: number; windowMinutes: number } | null;
}

/** A rule as the editor sends it: no id yet when it is new. */
export type RuleDraft = Omit<Rule, 'id'> & { id?: string };

export interface StoredRule {
  rule: Rule;
  updatedAt: number;
  updatedBy: string;
  lastMatchedAt: number | null;
}

export interface PolicyList {
  ok: true;
  rules: StoredRule[];
  defaultEffect: Effect;
  people: People;
}

/* ---------- Test bench ---------- */

export const TOOLS = ['add-comment', 'add-label', 'update-field', 'transition-issue', 'create-issue'] as const;
export type Tool = (typeof TOOLS)[number];

export interface ToolCallDraft {
  tool: Tool;
  inputs: Record<string, string>;
}

export type TraceStep =
  | { ruleId: string; ruleName: string; outcome: 'disabled' }
  | { ruleId: string; ruleName: string; outcome: 'match' }
  | { ruleId: string; ruleName: string; outcome: 'no-match'; failedOn: string };

export type DraftOutcome = { outcome: 'match' | 'disabled' | 'not-reached' } | { outcome: 'no-match'; failedOn: string };

export interface DryRun {
  ok: true;
  code: 'DRY_RUN';
  decision: 'cleared' | 'held' | 'refused';
  decidedBy: 'permission' | 'policy';
  enforced: boolean;
  rule: string | null;
  ruleId: string | null;
  reason: string;
  rateCapped: boolean;
  signals: string[];
  hits: Array<{ signal: string; technique: string; source: string | null; excerpt: string }>;
  trace: TraceStep[];
  draft: DraftOutcome | null;
  existingRequestId: string | null;
  target: { projectKey: string | null; issueKey: string | null; issueType: string | null };
}

export interface ToolResult {
  status: 'executed' | 'held' | 'refused' | 'failed' | 'error';
  requestId: string | null;
  decision: string | null;
  enforced: boolean;
  rule: string | null;
  reason: string;
  next: string;
  ledger: number[];
  notified?: boolean;
  notifyError?: string;
}

/* ---------- Settings ---------- */

export interface EditableSettings {
  mode: 'enforce' | 'monitor';
  defaultEffect: Effect;
  holdExpiryHours: number;
  approversGroup: string | null;
  fourEyes: boolean;
  notifyApprovers: boolean;
  snapshotRetentionDays: number;
  reviewBoard: boolean;
  boardModel: string;
  boardTokenBudget: number;
}

export interface SettingsView {
  ok: true;
  settings: EditableSettings;
  groups: string[];
  boardAvailable: boolean;
  models: Array<{ model: string; status: string; inputCredits: number; outputCredits: number }>;
  spend: {
    briefs: number;
    inputTokens: number;
    outputTokens: number;
    usd: number | null;
    byModel: Array<{ model: string; briefs: number; inputTokens: number; outputTokens: number; usd: number | null }>;
  };
}

export interface SettingsSaved {
  ok: true;
  code: 'SAVED' | 'UNCHANGED';
  settings: EditableSettings;
  changed: string[];
}

/* ---------- Issue panel ---------- */

export interface IssueActivity {
  ok: true;
  issueKey: string;
  approver: boolean;
  pending: Array<{ item: ApprovalItem; detail: ApprovalDetail | null }>;
  entries: EntryView[];
  people: People;
}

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
  /** `seen` is the reviewHash of the request as the page showed it. */
  approve: (requestId: string, note: string, seen: string) => call<Outcome>('approve', { requestId, note, seen }),
  reject: (requestId: string, note: string) => call<Outcome>('reject', { requestId, note }),
  revert: (seq: number) => call<Outcome>('revert', { seq }),
  listPolicies: () => call<PolicyList | Refusal>('listPolicies'),
  savePolicy: (rule: RuleDraft) => call<{ ok: true; code: 'CREATED' | 'UPDATED'; rule: Rule; ledger: number } | Refusal>('savePolicy', { rule: rule as unknown as Json }),
  deletePolicy: (id: string) => call<{ ok: true; code: 'DELETED'; ledger: number } | Refusal>('deletePolicy', { id }),
  dryRun: (draft: ToolCallDraft, rule?: RuleDraft) =>
    call<DryRun | Refusal>('dryRun', { tool: draft.tool, inputs: draft.inputs, ...(rule === undefined ? {} : { draft: rule as unknown as Json }) }),
  liveRun: (draft: ToolCallDraft) => call<{ ok: true; code: 'RAN'; result: ToolResult } | Refusal>('liveRun', { tool: draft.tool, inputs: draft.inputs }),
  ledgerMeta: () => call<LedgerMeta | Refusal>('ledgerMeta'),
  queryLedger: (filters: LedgerFilters, page: { beforeSeq?: number; limit?: number } = {}) => call<LedgerPage | Refusal>('queryLedger', { ...filters, ...page }),
  verifyChain: () => call<VerifyView | Refusal>('verifyChain'),
  checkCheckpoint: (checkpoint: Json) => call<CheckpointView | Refusal>('checkCheckpoint', { checkpoint }),
  getSettings: () => call<SettingsView | Refusal>('getSettings'),
  saveSettings: (patch: Partial<EditableSettings>) => call<SettingsSaved | Refusal>('saveSettings', patch as { [key: string]: Json }),
  getIssueActivity: () => call<IssueActivity | Refusal>('getIssueActivity'),
};
