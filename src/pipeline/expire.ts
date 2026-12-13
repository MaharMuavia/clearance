import type { PipelineDeps } from './deps';

/**
 * The hourly housekeeping: close held requests nobody decided in time, and drop snapshots
 * past their retention period. Ledger entries are never removed.
 */

export const SYSTEM = 'system';
const BATCH = 100;
const DAY = 86_400_000;

export interface HourlyResult {
  expired: number;
  purged: number;
}

export async function runHourly(deps: PipelineDeps): Promise<HourlyResult> {
  const now = deps.now();
  const settings = await deps.settings.load();

  let expired = 0;
  for (const request of await deps.requests.listOverdue(now, BATCH)) {
    // The conditional update decides who expires it, so a request approved in the same
    // instant is left alone and gets no expiry entry.
    if (!(await deps.requests.transition(request.id, 'pending', 'expired', { decidedAt: now }))) continue;
    await deps.ledger.append({
      ts: now,
      event: 'expiry',
      actor: SYSTEM,
      approver: null,
      agentLabel: null,
      tool: request.tool,
      target: { project: request.projectKey, issue: request.issueKey },
      decision: null,
      enforced: true,
      ruleId: request.ruleId,
      requestId: request.id,
      payloadHash: request.payloadHash,
      refSeq: null,
      detail: {},
    });
    expired += 1;
  }

  const purged = await deps.snapshots.purgeBefore(now - settings.snapshotRetentionDays * DAY);
  return { expired, purged };
}
