import { z } from 'zod';

/**
 * The caller's identity comes from the Forge invocation context only, never from action inputs.
 *
 * Verified live on 13 Dec 2026 (docs/VERIFIED.md, item 3): for a rovo:action the second handler
 * argument carries the caller at `context.principal.accountId`. The payload also contains a
 * `context.accountId`, but the payload is where LLM-extracted inputs arrive, so it is never
 * read for identity.
 */

const contextSchema = z
  .object({
    principal: z.object({ accountId: z.string().min(1).max(128) }).passthrough(),
  })
  .passthrough();

export interface Caller {
  accountId: string;
}

export function resolveCaller(context: unknown): Caller | null {
  const parsed = contextSchema.safeParse(context);
  return parsed.success ? { accountId: parsed.data.principal.accountId } : null;
}

const resolverContextSchema = z.object({ accountId: z.string().min(1).max(128) }).passthrough();

/**
 * The caller of a UI resolver. For a resolver the platform puts the signed-in user at
 * `context.accountId` (the first argument's `context`, never its `payload`).
 */
export function resolverCaller(context: unknown): Caller | null {
  const parsed = resolverContextSchema.safeParse(context);
  return parsed.success ? { accountId: parsed.data.accountId } : null;
}

/**
 * Describes the shape of a value as key names and primitive type names only.
 * Used by the Phase 0 diagnostic so the real context shape can be recorded without
 * logging any value (ids, issue content, user data).
 */
export function describeShape(value: unknown, depth = 2): unknown {
  if (value === null) return 'null';
  if (Array.isArray(value)) return `array(${value.length})`;
  if (typeof value !== 'object') return typeof value;
  if (depth === 0) return 'object';
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    out[key] = describeShape(child, depth - 1);
  }
  return out;
}
