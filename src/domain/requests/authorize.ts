/**
 * Who may decide a held request or revert a change. Jira admins always may; otherwise the
 * person must be in the configured approvers group. With four-eyes on, nobody approves
 * their own request, whatever their role.
 */

export type AuthorizeCode = 'NOT_APPROVER' | 'SELF_APPROVAL';
export type Authorized = { ok: true } | { ok: false; code: AuthorizeCode; reason: string };

export interface RoleFacts {
  isAdmin: boolean;
  /** Names of the groups the person belongs to. */
  groups: readonly string[];
  approversGroup: string | null;
}

export interface DecideFacts extends RoleFacts {
  fourEyes: boolean;
  approver: string;
  requester: string;
}

export function isApprover(facts: RoleFacts): boolean {
  return facts.isAdmin || (facts.approversGroup !== null && facts.groups.includes(facts.approversGroup));
}

const NOT_APPROVER: Authorized = {
  ok: false,
  code: 'NOT_APPROVER',
  reason: 'Only Jira admins and members of the approvers group can do this.',
};

export function mayDecide(facts: DecideFacts): Authorized {
  if (!isApprover(facts)) return NOT_APPROVER;
  if (facts.fourEyes && facts.approver === facts.requester) {
    return { ok: false, code: 'SELF_APPROVAL', reason: 'You cannot approve your own request. Someone else has to.' };
  }
  return { ok: true };
}

export function mayRevert(facts: RoleFacts): Authorized {
  return isApprover(facts) ? { ok: true } : NOT_APPROVER;
}
