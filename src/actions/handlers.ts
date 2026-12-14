import type { WriteTool } from '../domain/tools/catalog';
import type { PipelineDeps } from '../pipeline/deps';
import { liveDeps } from '../pipeline/live';
import { runWriteTool } from '../pipeline/run';
import { queryLedgerTool, verifyChainTool } from '../pipeline/audit';
import { getRequestStatus, listMyRequests } from '../pipeline/status';
import { describeShape, resolveCaller } from './context';

/**
 * The rovo:action handlers. Each is a thin shell: resolve the caller from the invocation
 * context, hand over to the pipeline, log the outcome, return a compact JSON string.
 *
 * Logs carry outcomes only: never inputs, issue content, issue keys or account ids.
 */

/**
 * Which keys the platform attached to the call, by name and type only. Recorded so the
 * difference between a Rovo agent and an outside MCP client can be seen in the logs.
 */
function callShape(payload: unknown): unknown {
  if (typeof payload !== 'object' || payload === null) return typeof payload;
  return describeShape((payload as { context?: unknown }).context, 1);
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UNKNOWN_ERROR';
}

export function writeToolHandler(tool: WriteTool, deps: PipelineDeps = liveDeps) {
  return async (payload: unknown, context: unknown): Promise<string> => {
    const started = Date.now();
    // If the tables cannot be made, the pipeline reports the storage error itself.
    await deps.ready().catch(() => undefined);
    const result = await runWriteTool(deps, tool, payload, resolveCaller(context));
    console.info(
      JSON.stringify({
        tool,
        status: result.status,
        decision: result.decision,
        enforced: result.enforced,
        held: result.requestId !== null,
        notified: result.notified ?? null,
        notifyError: result.notifyError ?? null,
        ledger: result.ledger,
        ms: Date.now() - started,
        via: callShape(payload),
      }),
    );
    return JSON.stringify(result);
  };
}

function readToolHandler<T extends { status: string }>(
  tool: string,
  run: (deps: PipelineDeps, payload: unknown, caller: ReturnType<typeof resolveCaller>) => Promise<T>,
  failure: (reason: string) => T,
  deps: PipelineDeps = liveDeps,
) {
  return async (payload: unknown, context: unknown): Promise<string> => {
    const started = Date.now();
    let result: T;
    try {
      await deps.ready();
      result = await run(deps, payload, resolveCaller(context));
    } catch (error) {
      result = failure(`Clearance could not read its records (${errorName(error)}).`);
    }
    console.info(JSON.stringify({ tool, status: result.status, ms: Date.now() - started }));
    return JSON.stringify(result);
  };
}

export const getRequestStatusHandler = readToolHandler('get-request-status', getRequestStatus, (reason) => ({
  status: 'not-found' as const,
  requestId: null,
  decision: null,
  rule: null,
  reason,
  next: 'Tell the user the status could not be read, and try again later.',
  note: null,
}));

export const listMyRequestsHandler = readToolHandler('list-my-requests', listMyRequests, (reason) => ({
  status: 'error' as const,
  requests: [],
  next: `${reason} Tell the user, and try again later.`,
}));

// The Auditor's read tools. The log line carries the status only: no filters, no rows.
export const queryLedgerHandler = readToolHandler('query-ledger', queryLedgerTool, (reason) => ({
  status: 'error' as const,
  scope: 'your-projects' as const,
  since: null,
  count: 0,
  truncated: false,
  summary: { cleared: 0, held: 0, refused: 0, notEnforced: 0, executedChanges: 0, approvals: 0, rejections: 0, reverts: 0 },
  entries: [],
  next: `${reason} Tell the user, and try again later.`,
}));

export const verifyChainHandler = readToolHandler('verify-chain', verifyChainTool, (reason) => ({
  status: 'error' as const,
  fresh: false,
  checked: null,
  headSeq: null,
  breakSeq: null,
  breakReason: null,
  checkedAt: null,
  next: `${reason} Tell the user, and try again later.`,
}));
