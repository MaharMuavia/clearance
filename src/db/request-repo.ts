import { z } from 'zod';
import { SIGNALS } from '../domain/signals';
import { REQUEST_STATUSES } from '../domain/requests/model';
import type { HoldRequest, RequestStatus } from '../domain/requests/model';
import { limitClause } from './sql';
import type { SqlPort } from './sql';

/** Held requests. Status only ever changes through `transition`, one conditional UPDATE. */

export interface TransitionPatch {
  decidedAt?: number;
  decidedBy?: string;
  decisionNote?: string;
  executedAt?: number;
  failureReason?: string;
}

export interface RequestRepo {
  insert(request: HoldRequest): Promise<void>;
  get(id: string): Promise<HoldRequest | null>;
  /** The caller's pending request for this exact payload, if there is one (agents retry). */
  findPending(requester: string, payloadHash: string): Promise<HoldRequest | null>;
  /** The requester's own requests, newest first. */
  listByRequester(requester: string, limit: number): Promise<HoldRequest[]>;
  /**
   * Moves a request from one status to another. Resolves to true for exactly one caller:
   * the UPDATE only matches while the request is still in `from`.
   */
  transition(id: string, from: RequestStatus, to: RequestStatus, patch?: TransitionPatch): Promise<boolean>;
  /** Requests about one issue, in any status, newest first. */
  listByIssue(issueKey: string, limit: number): Promise<HoldRequest[]>;
  /** Pending requests whose expiry time has passed, oldest first. */
  listOverdue(now: number, limit: number): Promise<HoldRequest[]>;
  /** Requests in any of the given statuses, newest first. */
  listByStatus(statuses: readonly RequestStatus[], limit: number): Promise<HoldRequest[]>;
  /**
   * Replaces the stored target snapshot and detector hits of a request that is still pending,
   * after the target changed under it. Resolves to false when it is no longer pending.
   */
  refreshTarget(id: string, before: HoldRequest['before'], hits: HoldRequest['hits']): Promise<boolean>;
}

const bigint = z.union([z.number(), z.string().regex(/^\d+$/)]).transform(Number);
const jsonObject = z.string().transform((value, ctx) => {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as HoldRequest['inputs'];
  } catch {
    // Reported below.
  }
  ctx.addIssue({ code: 'custom', message: 'not a JSON object' });
  return z.NEVER;
});
const hitSchema = z.object({
  signal: z.enum(SIGNALS),
  technique: z.string(),
  offset: z.number().int().min(0),
  length: z.number().int().min(0),
  excerpt: z.string(),
  source: z.string().optional(),
});
const hits = z.string().transform((value, ctx) => {
  try {
    const parsed = z.array(hitSchema).safeParse(JSON.parse(value));
    if (parsed.success) return parsed.data;
  } catch {
    // Reported below.
  }
  ctx.addIssue({ code: 'custom', message: 'not a list of hits' });
  return z.NEVER;
});

const rowSchema = z
  .object({
    id: z.string(),
    status: z.enum(REQUEST_STATUSES),
    requester: z.string(),
    agent_label: z.string().nullable(),
    tool: z.string(),
    project_key: z.string(),
    issue_key: z.string().nullable(),
    inputs_json: jsonObject,
    payload_hash: z.string(),
    rule_id: z.string().nullable(),
    reason: z.string(),
    hits_json: hits,
    before_json: jsonObject,
    created_at: bigint,
    expires_at: bigint,
    decided_at: bigint.nullable(),
    decided_by: z.string().nullable(),
    decision_note: z.string().nullable(),
    executed_at: bigint.nullable(),
    failure_reason: z.string().nullable(),
  })
  .transform(
    (r): HoldRequest => ({
      id: r.id,
      status: r.status,
      requester: r.requester,
      agentLabel: r.agent_label,
      tool: r.tool,
      projectKey: r.project_key,
      issueKey: r.issue_key,
      inputs: r.inputs_json,
      payloadHash: r.payload_hash,
      ruleId: r.rule_id,
      reason: r.reason,
      hits: r.hits_json,
      before: r.before_json,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      decidedAt: r.decided_at,
      decidedBy: r.decided_by,
      decisionNote: r.decision_note,
      executedAt: r.executed_at,
      failureReason: r.failure_reason,
    }),
  );

const COLUMNS = `id, status, requester, agent_label, tool, project_key, issue_key, inputs_json, payload_hash,
  rule_id, reason, hits_json, before_json, created_at, expires_at, decided_at, decided_by, decision_note,
  executed_at, failure_reason`;

function decode(row: unknown): HoldRequest {
  const parsed = rowSchema.safeParse(row);
  if (!parsed.success) throw new TypeError('a stored request is unreadable');
  return parsed.data;
}

export function requestRepo(db: SqlPort): RequestRepo {
  return {
    async insert(r) {
      await db.run(
        `INSERT INTO requests (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.id,
          r.status,
          r.requester,
          r.agentLabel,
          r.tool,
          r.projectKey,
          r.issueKey,
          JSON.stringify(r.inputs),
          r.payloadHash,
          r.ruleId,
          r.reason,
          JSON.stringify(r.hits),
          JSON.stringify(r.before),
          r.createdAt,
          r.expiresAt,
          r.decidedAt,
          r.decidedBy,
          r.decisionNote,
          r.executedAt,
          r.failureReason,
        ],
      );
    },

    async get(id) {
      const rows = await db.select(`SELECT ${COLUMNS} FROM requests WHERE id = ?`, [id]);
      return rows[0] === undefined ? null : decode(rows[0]);
    },

    async findPending(requester, payloadHash) {
      const rows = await db.select(
        `SELECT ${COLUMNS} FROM requests WHERE requester = ? AND payload_hash = ? AND status = 'pending'
         ORDER BY created_at DESC LIMIT 1`,
        [requester, payloadHash],
      );
      return rows[0] === undefined ? null : decode(rows[0]);
    },

    async listByRequester(requester, limit) {
      const rows = await db.select(
        `SELECT ${COLUMNS} FROM requests WHERE requester = ? ORDER BY created_at DESC, id DESC ${limitClause(limit, 50)}`,
        [requester],
      );
      return rows.map(decode);
    },

    async listByIssue(issueKey, limit) {
      const rows = await db.select(
        `SELECT ${COLUMNS} FROM requests WHERE issue_key = ? ORDER BY created_at DESC, id DESC ${limitClause(limit, 50)}`,
        [issueKey],
      );
      return rows.map(decode);
    },

    async listOverdue(now, limit) {
      const rows = await db.select(
        `SELECT ${COLUMNS} FROM requests WHERE status = 'pending' AND expires_at <= ? ORDER BY expires_at ASC ${limitClause(limit, 200)}`,
        [now],
      );
      return rows.map(decode);
    },

    async listByStatus(statuses, limit) {
      if (statuses.length === 0) return [];
      const rows = await db.select(
        `SELECT ${COLUMNS} FROM requests WHERE status IN (${statuses.map(() => '?').join(', ')})
         ORDER BY created_at DESC, id DESC ${limitClause(limit, 100)}`,
        [...statuses],
      );
      return rows.map(decode);
    },

    async refreshTarget(id, before, hits) {
      const changed = await db.run(`UPDATE requests SET before_json = ?, hits_json = ? WHERE id = ? AND status = 'pending'`, [
        JSON.stringify(before),
        JSON.stringify(hits),
        id,
      ]);
      return changed === 1;
    },

    async transition(id, from, to, patch = {}) {
      const changed = await db.run(
        `UPDATE requests SET status = ?,
           decided_at = COALESCE(?, decided_at),
           decided_by = COALESCE(?, decided_by),
           decision_note = COALESCE(?, decision_note),
           executed_at = COALESCE(?, executed_at),
           failure_reason = COALESCE(?, failure_reason)
         WHERE id = ? AND status = ?`,
        [
          to,
          patch.decidedAt ?? null,
          patch.decidedBy ?? null,
          patch.decisionNote ?? null,
          patch.executedAt ?? null,
          patch.failureReason ?? null,
          id,
          from,
        ],
      );
      return changed === 1;
    },
  };
}
