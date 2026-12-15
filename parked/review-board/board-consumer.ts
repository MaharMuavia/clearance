import { z } from 'zod';
import { forgeLlm } from './forge-llm';
import { runBoard } from '../../src/pipeline/board';
import { liveDeps } from '../../src/pipeline/live';

/**
 * The consumer behind the review-board queue. One event is one held request.
 *
 * It never throws. Forge delivers a failed event again, and a second delivery would ask the
 * models, and be billed, a second time. Whatever goes wrong ends as a log line and a brief
 * that says "unavailable"; the hold itself is untouched either way.
 *
 * The log line is content-free: statuses, reasons and token counts. Never issue text.
 */

/** Forge allows this function 300 seconds. Three parallel calls and one more fit twice over. */
const CALL_TIMEOUT_MS = 45_000;

const eventSchema = z.object({ body: z.object({ requestId: z.string().min(1).max(64) }) });

export async function boardConsumerHandler(event: unknown): Promise<void> {
  const parsed = eventSchema.safeParse(event);
  if (!parsed.success) {
    console.warn(JSON.stringify({ job: 'board', status: 'skipped', note: 'bad-event' }));
    return;
  }
  try {
    const outcome = await runBoard({ ...liveDeps, llm: forgeLlm, callTimeoutMs: CALL_TIMEOUT_MS }, parsed.data.body.requestId);
    console.info(JSON.stringify({ job: 'board', ...outcome }));
  } catch (error) {
    console.error(JSON.stringify({ job: 'board', status: 'error', error: error instanceof Error ? error.name : 'unknown' }));
  }
}
