import type { StoredRule } from '../../src/db/policy-repo';
import type { Snapshot } from '../../src/db/snapshot-repo';
import { appendEntry } from '../../src/domain/ledger/append';
import type { LedgerBody, StoredEntry } from '../../src/domain/ledger/chain';
import { defaultRules } from '../../src/domain/policy/defaults';
import type { Rule } from '../../src/domain/policy/model';
import type { HoldRequest, RequestStatus } from '../../src/domain/requests/model';
import { DEFAULT_SETTINGS } from '../../src/domain/settings';
import type { Settings } from '../../src/domain/settings';
import type { PipelineDeps } from '../../src/pipeline/deps';
import { FakeJira } from './fake-jira';

/**
 * In-memory versions of every store the pipeline uses, behaving like the real ones: the
 * ledger really chains its entries, and a request changes status only from the expected one.
 */

export const T0 = Date.UTC(2026, 11, 15, 9, 0, 0);

export interface World {
  deps: PipelineDeps;
  jira: FakeJira;
  entries: StoredEntry[];
  rules: StoredRule[];
  requests: Map<string, HoldRequest>;
  snapshots: Snapshot[];
  settings: Settings;
  touched: string[];
  clock: { now: number };
  /** Make the next ledger appends throw, as they would if the database were unavailable. */
  breakLedger(error?: Error): void;
  addRule(rule: Partial<Rule> & { id: string }): void;
}

export function world(): World {
  const jira = new FakeJira();
  const entries: StoredEntry[] = [];
  const requests = new Map<string, HoldRequest>();
  const snapshots: Snapshot[] = [];
  const touched: string[] = [];
  const clock = { now: T0 };
  let nextRule = 0;
  const rules: StoredRule[] = defaultRules(() => `default-${String((nextRule += 1)).padStart(2, '0')}`).map((rule) => ({
    rule,
    updatedAt: T0,
    updatedBy: 'system',
    lastMatchedAt: null,
  }));
  let ledgerError: Error | null = null;
  let nextId = 0;

  const state: World = {
    jira,
    entries,
    rules,
    requests,
    snapshots,
    settings: { ...DEFAULT_SETTINGS },
    touched,
    clock,
    breakLedger(error = new Error('SQL_EXECUTION_ERROR')) {
      ledgerError = error;
    },
    addRule(rule) {
      const [template] = defaultRules(() => rule.id);
      if (template === undefined) throw new Error('no template rule');
      rules.push({
        rule: {
          ...template,
          name: rule.id,
          priority: 5,
          effect: 'allow',
          reason: 'Test rule.',
          ...rule,
          match: { ...template.match, signals: [], ...rule.match },
        },
        updatedAt: T0,
        updatedBy: 'test',
        lastMatchedAt: null,
      });
    },
    deps: {
      jira,
      now: () => clock.now,
      newId: () => `id-${String((nextId += 1)).padStart(4, '0')}`,
      settings: { load: async () => ({ ...state.settings }) },
      ledger: {
        append(body: LedgerBody) {
          if (ledgerError !== null) return Promise.reject(ledgerError);
          return appendEntry({
            head: async () => {
              const last = entries.at(-1);
              return last === undefined ? null : { seq: last.seq, hash: last.hash };
            },
            insert: async (entry) => {
              entries.push(entry);
              return true;
            },
          }, body);
        },
        countDecisionsSince: async (actor, tool, since) =>
          entries.filter(
            (entry) =>
              entry.event === 'decision' &&
              entry.actor === actor &&
              entry.tool === tool &&
              entry.ts >= since &&
              (entry.decision === 'cleared' || entry.decision === 'held'),
          ).length,
      },
      policies: {
        list: async () => rules.map((stored) => ({ ...stored })),
        touchMatched: async (id) => {
          touched.push(id);
        },
      },
      requests: {
        insert: async (request) => {
          requests.set(request.id, structuredClone(request));
        },
        get: async (id) => structuredClone(requests.get(id) ?? null),
        findPending: async (requester, payloadHash) => {
          const matches = [...requests.values()]
            .filter((item) => item.requester === requester && item.payloadHash === payloadHash && item.status === 'pending')
            .sort((a, b) => b.createdAt - a.createdAt);
          return structuredClone(matches[0] ?? null);
        },
        listByRequester: async (requester, limit) =>
          [...requests.values()]
            .filter((item) => item.requester === requester)
            .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
            .slice(0, limit)
            .map((item) => structuredClone(item)),
        transition: async (id, from: RequestStatus, to: RequestStatus, patch = {}) => {
          const request = requests.get(id);
          if (request === undefined || request.status !== from) return false;
          request.status = to;
          if (patch.decidedAt !== undefined) request.decidedAt = patch.decidedAt;
          if (patch.decidedBy !== undefined) request.decidedBy = patch.decidedBy;
          if (patch.decisionNote !== undefined) request.decisionNote = patch.decisionNote;
          if (patch.executedAt !== undefined) request.executedAt = patch.executedAt;
          if (patch.failureReason !== undefined) request.failureReason = patch.failureReason;
          return true;
        },
      },
      snapshots: {
        insert: async (snapshot) => {
          snapshots.push(structuredClone(snapshot));
        },
      },
    },
  };
  return state;
}
