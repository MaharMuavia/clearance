import { emptyBrief } from '../domain/board/brief';
import type { Settings } from '../domain/settings';
import type { PipelineDeps } from './deps';

/**
 * Sends a held request to the review board. Best effort by design: the hold exists and can
 * be approved or rejected whether or not a review ever arrives. Resolves to whether the
 * review was queued; never rejects.
 */
export async function queueReview(
  deps: Pick<PipelineDeps, 'briefs' | 'board' | 'boardAvailable'>,
  settings: Pick<Settings, 'reviewBoard' | 'boardModel'>,
  requestId: string,
  now: number,
): Promise<boolean> {
  if (!deps.boardAvailable || !settings.reviewBoard) return false;
  try {
    await deps.briefs.queue(requestId, now);
  } catch {
    return false;
  }
  try {
    await deps.board.enqueue(requestId);
    return true;
  } catch {
    // Nothing will ever pick the review up, so the approver is told now rather than left waiting.
    await deps.briefs.save(requestId, emptyBrief(settings.boardModel, 'error'), now).catch(() => undefined);
    return false;
  }
}
