import type { HoldRequest, RequestStatus } from './model';

/**
 * The only moves a held request can make. Every one of them is carried out as a single
 * conditional update in the store, so each can happen at most once.
 */
const TRANSITIONS: Record<RequestStatus, readonly RequestStatus[]> = {
  pending: ['approved', 'rejected', 'expired'],
  approved: ['executed', 'failed'],
  rejected: [],
  expired: [],
  executed: [],
  failed: [],
};

export function canTransition(from: RequestStatus, to: RequestStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** A pending request whose time has run out, whether or not the hourly job has marked it yet. */
export function isOverdue(request: Pick<HoldRequest, 'status' | 'expiresAt'>, now: number): boolean {
  return request.status === 'pending' && request.expiresAt <= now;
}
