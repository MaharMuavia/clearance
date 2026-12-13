import { isApprover } from '../domain/requests/authorize';
import type { RoleFacts } from '../domain/requests/authorize';
import type { Settings } from '../domain/settings';
import type { Actor, JiraGateway } from '../jira/gateway';

/**
 * Reads, from Jira and as the person in the session, the facts their role depends on. Asked
 * again on every call: a role is never cached and never taken from the frontend.
 */

const SESSION: Actor = { kind: 'session' };

export type RoleResult = { ok: true; facts: RoleFacts; approver: boolean } | { ok: false; reason: string };

export async function loadRole(jira: JiraGateway, settings: Pick<Settings, 'approversGroup'>): Promise<RoleResult> {
  const admin = await jira.isAdmin(SESSION);
  if (!admin.ok) return { ok: false, reason: `Your Jira permissions could not be read (${admin.error}). Nothing was changed.` };
  let groups: string[] = [];
  if (!admin.data && settings.approversGroup !== null) {
    const mine = await jira.myGroups(SESSION);
    if (!mine.ok) return { ok: false, reason: `Your groups could not be read (${mine.error}). Nothing was changed.` };
    groups = mine.data;
  }
  const facts: RoleFacts = { isAdmin: admin.data, groups, approversGroup: settings.approversGroup };
  return { ok: true, facts, approver: isApprover(facts) };
}
