import { z } from 'zod';
import type { LedgerFilter } from '../db/ledger-repo';
import { DECISIONS, LEDGER_EVENTS } from '../domain/ledger/chain';
import { compareCheckpoint, parseCheckpoint } from '../domain/ledger/checkpoint';
import type { Checkpoint } from '../domain/ledger/checkpoint';
import { WRITE_TOOLS } from '../domain/tools/catalog';
import type { Caller, PipelineDeps } from '../pipeline/deps';
import { entryViews, ledgerAccess, readEntries } from '../pipeline/ledger-view';
import type { EntryView } from '../pipeline/ledger-view';
import { NOT_APPROVER, SESSION, UNIDENTIFIED, namesFor, refuse } from './views';
import type { Refusal } from './views';

/**
 * What the Ledger page reads and does. Reading follows the rule in pipeline/ledger-view.ts:
 * approvers and admins see everything, everyone else the projects they can browse.
 * Verifying the chain and comparing a checkpoint are for approvers and admins.
 */

const DEFAULT_PAGE = 50;

const filterSchema = z
  .object({
    project: z.string().regex(/^[A-Z][A-Z0-9_]{1,31}$/).optional(),
    actor: z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/).optional(),
    tool: z.enum(WRITE_TOOLS).optional(),
    decision: z.enum(DECISIONS).optional(),
    event: z.enum(LEDGER_EVENTS).optional(),
    /** Entries at or after this time, epoch milliseconds. */
    from: z.number().int().min(0).optional(),
    /** Entries before this time. */
    to: z.number().int().min(0).optional(),
    beforeSeq: z.number().int().min(1).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .strict();

export type LedgerMeta =
  | {
      ok: true;
      /** all: every entry. projects: only the projects this person can browse. */
      scope: 'all' | 'projects';
      projects: Array<{ key: string; name: string }>;
      /** Whether this person may verify the chain, compare a checkpoint and revert. */
      canVerify: boolean;
      lastCheck: { ok: boolean; at: number; checked: number; breakSeq: number | null } | null;
    }
  | Refusal;

export async function ledgerMeta(deps: PipelineDeps, caller: Caller | null): Promise<LedgerMeta> {
  if (caller === null) return UNIDENTIFIED;
  const access = await ledgerAccess(deps);
  if (!access.ok) return refuse('ERROR', access.reason);
  const [projects, check] = await Promise.all([deps.jira.listProjects(SESSION), access.approver ? deps.checks.latest() : null]);
  return {
    ok: true,
    scope: access.scope.kind,
    projects: projects.ok ? projects.data : [],
    canVerify: access.approver,
    lastCheck: check === null ? null : { ok: check.ok, at: check.ts, checked: check.checked, breakSeq: check.breakSeq },
  };
}

export type LedgerPage =
  | {
      ok: true;
      /** Newest first. */
      entries: EntryView[];
      /** Pass as beforeSeq for the next, older page. Null when there is none. */
      next: number | null;
      people: Record<string, string>;
    }
  | Refusal;

export async function queryLedger(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<LedgerPage> {
  if (caller === null) return UNIDENTIFIED;
  const parsed = filterSchema.safeParse(payload ?? {});
  if (!parsed.success) return refuse('INVALID_INPUT', 'That is not a filter the ledger knows.');
  const access = await ledgerAccess(deps);
  if (!access.ok) return refuse('ERROR', access.reason);

  const { from, to, limit, ...rest } = parsed.data;
  const filter: LedgerFilter = { ...rest, ...(from === undefined ? {} : { since: from }), ...(to === undefined ? {} : { until: to }) };
  const page = await readEntries(deps, access, filter, limit ?? DEFAULT_PAGE);
  const entries = await entryViews(deps, page.entries, await deps.policies.list(), access.approver);
  return {
    ok: true,
    entries,
    next: page.more ? (entries.at(-1)?.seq ?? null) : null,
    people: await namesFor(deps, entries.flatMap((entry) => [entry.actor, entry.approver])),
  };
}

export type VerifyView =
  | {
      ok: true;
      code: 'INTACT' | 'BROKEN';
      /** How many entries were checked before the walk ended. */
      checked: number;
      break: { seq: number; reason: string } | null;
      /** The head of the chain as just verified, to keep outside the app. Null when broken or empty. */
      checkpoint: Checkpoint | null;
      at: number;
    }
  | Refusal;

/** Walks the whole chain now and records the outcome, as the daily job does. */
export async function verifyChainNow(deps: PipelineDeps, caller: Caller | null): Promise<VerifyView> {
  if (caller === null) return UNIDENTIFIED;
  const access = await ledgerAccess(deps);
  if (!access.ok) return refuse('ERROR', access.reason);
  if (!access.approver) return NOT_APPROVER;

  const now = deps.now();
  const result = await deps.ledger.verify();
  await deps.checks.record(deps.newId(), result, caller.accountId, now);
  if (!result.ok) {
    return { ok: true, code: 'BROKEN', checked: result.checked, break: { seq: result.break.seq, reason: result.break.reason }, checkpoint: null, at: now };
  }
  const checkpoint = result.head === null ? null : { seq: result.head.seq, hash: result.head.hash, ts: now };
  return { ok: true, code: 'INTACT', checked: result.checked, break: null, checkpoint, at: now };
}

const checkpointInput = z.object({ checkpoint: z.unknown() });

export type CheckpointView = { ok: true; code: 'MATCH' | 'MISMATCH' | 'MISSING'; seq: number; ts: number } | Refusal;

/**
 * Compares a checkpoint someone kept outside the app with the entry stored at that position
 * now. A mismatch means the chain was rewritten after the checkpoint was taken.
 */
export async function checkCheckpoint(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<CheckpointView> {
  if (caller === null) return UNIDENTIFIED;
  const access = await ledgerAccess(deps);
  if (!access.ok) return refuse('ERROR', access.reason);
  if (!access.approver) return NOT_APPROVER;
  const input = checkpointInput.safeParse(payload);
  const checkpoint = input.success ? parseCheckpoint(input.data.checkpoint) : null;
  if (checkpoint === null) return refuse('INVALID_INPUT', 'That is not a Clearance checkpoint. It should hold a seq, a hash and a ts.');

  const outcome = compareCheckpoint(checkpoint, await deps.ledger.hashAt(checkpoint.seq));
  const code = outcome === 'match' ? 'MATCH' : outcome === 'mismatch' ? 'MISMATCH' : 'MISSING';
  return { ok: true, code, seq: checkpoint.seq, ts: checkpoint.ts };
}
