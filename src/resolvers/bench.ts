import { z } from 'zod';
import { RESERVED_LABELS, WRITE_TOOLS } from '../domain/tools/catalog';
import type { Caller, PipelineDeps } from '../pipeline/deps';
import { dryRun } from '../pipeline/dry-run';
import type { DryRun } from '../pipeline/dry-run';
import { runWriteTool } from '../pipeline/run';
import type { ToolResult } from '../pipeline/run';
import { UNIDENTIFIED, adminOnly, refuse } from './views';
import type { Refusal } from './views';

/**
 * The test bench: compose a tool call and either rehearse it or run it for real, as the
 * person at the screen. Jira admins only. A live run is the same pipeline an agent's call
 * goes through, with the same permissions, the same rules and the same ledger.
 */

/** The agent label on every live run from the bench. Shown as self-reported, like any label. */
export const BENCH_LABEL = RESERVED_LABELS.bench;

const callSchema = z
  .object({
    tool: z.enum(WRITE_TOOLS),
    inputs: z.record(z.string(), z.string().max(40_000)),
    /** A rule to try along with the stored ones, without saving it. Dry runs only. */
    draft: z.unknown().optional(),
  })
  .strict();

const NOT_A_CALL = refuse('INVALID_INPUT', 'Choose one of the governed tools and fill in its inputs.');

export async function dryRunCall(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<DryRun | Refusal> {
  const refused = await adminOnly(deps, caller);
  if (refused !== null || caller === null) return refused ?? UNIDENTIFIED;
  const parsed = callSchema.safeParse(payload);
  if (!parsed.success) return NOT_A_CALL;
  return dryRun(deps, parsed.data.tool, parsed.data.inputs, parsed.data.draft, caller);
}

export type LiveRun = { ok: true; code: 'RAN'; result: ToolResult } | Refusal;

export async function liveRunCall(deps: PipelineDeps, payload: unknown, caller: Caller | null): Promise<LiveRun> {
  const refused = await adminOnly(deps, caller);
  if (refused !== null || caller === null) return refused ?? UNIDENTIFIED;
  const parsed = callSchema.omit({ draft: true }).strict().safeParse(payload);
  if (!parsed.success) return NOT_A_CALL;
  const result = await runWriteTool(deps, parsed.data.tool, parsed.data.inputs, caller, 'bench');
  return { ok: true, code: 'RAN', result };
}
