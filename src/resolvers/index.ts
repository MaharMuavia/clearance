import Resolver from '@forge/resolver';
import { describeShape, resolverCaller } from '../actions/context';
import { approveRequest, rejectRequest } from '../pipeline/decide-request';
import type { Caller, PipelineDeps } from '../pipeline/deps';
import { liveDeps } from '../pipeline/live';
import { revertChange } from '../pipeline/revert';
import { dryRunCall, liveRunCall } from './bench';
import { createSample, getHome, listMine, setupOptions, setupStep } from './home';
import { getIssueActivity } from './issue';
import { checkCheckpoint, ledgerMeta, queryLedger, verifyChainNow } from './ledger';
import { deletePolicy, listPolicies, savePolicy } from './policies';
import { getSettings, saveSettings } from './settings';
import { getApproval, listApprovals, whoAmI } from './views';

/**
 * The backend of the Clearance pages. Each resolver is a thin shell: identify the caller
 * from the invocation context, hand over to a function that re-checks their role, log the
 * outcome, and return the result as data. A resolver never throws.
 *
 * Logs carry outcomes only: never inputs, issue content, issue keys or account ids.
 */

type Outcome = { ok: boolean; code?: string };

function define(
  resolver: Resolver,
  name: string,
  run: (deps: PipelineDeps, payload: unknown, caller: Caller | null, context: unknown) => Promise<Outcome>,
  extra: (result: Outcome) => Record<string, unknown> = () => ({}),
): void {
  resolver.define(name, async ({ payload, context }) => {
    const started = Date.now();
    let result: Outcome;
    try {
      await liveDeps.ready();
      result = await run(liveDeps, payload, resolverCaller(context), context);
    } catch (error) {
      const code = error instanceof Error ? error.name : 'UNKNOWN_ERROR';
      result = { ok: false, code: 'ERROR', ...{ reason: `Clearance could not complete this (${code}).` } };
    }
    console.info(
      JSON.stringify({ resolver: name, ok: result.ok, code: result.code ?? null, ms: Date.now() - started, ...extra(result), via: describeShape(context, 1) }),
    );
    return result;
  });
}

const resolver = new Resolver();

define(resolver, 'whoAmI', (deps, _payload, caller) => whoAmI(deps, caller));
define(resolver, 'listApprovals', listApprovals);
define(resolver, 'getApproval', getApproval);
define(resolver, 'getHome', (deps, _payload, caller) => getHome(deps, caller));
define(resolver, 'setupOptions', (deps, _payload, caller) => setupOptions(deps, caller));
define(resolver, 'setupStep', setupStep);
define(resolver, 'createSample', createSample, (result) => ({ calls: ((result as { calls?: Array<{ status: string }> }).calls ?? []).map((call) => call.status) }));
define(resolver, 'listMine', (deps, _payload, caller) => listMine(deps, caller));
define(resolver, 'listPolicies', (deps, _payload, caller) => listPolicies(deps, caller));
define(resolver, 'savePolicy', savePolicy);
define(resolver, 'deletePolicy', deletePolicy);
define(resolver, 'dryRun', dryRunCall, (result) => ({ decision: (result as { decision?: unknown }).decision ?? null }));
define(resolver, 'liveRun', liveRunCall, (result) => {
  const run = (result as { result?: { status?: unknown; decision?: unknown; ledger?: unknown } }).result;
  return { status: run?.status ?? null, decision: run?.decision ?? null, ledger: run?.ledger ?? [] };
});
define(resolver, 'ledgerMeta', (deps, _payload, caller) => ledgerMeta(deps, caller));
define(resolver, 'queryLedger', queryLedger, (result) => ({ rows: ((result as { entries?: unknown[] }).entries ?? []).length }));
define(resolver, 'verifyChain', (deps, _payload, caller) => verifyChainNow(deps, caller), (result) => ({ checked: (result as { checked?: unknown }).checked ?? null }));
define(resolver, 'checkCheckpoint', checkCheckpoint);
define(resolver, 'getSettings', (deps, _payload, caller) => getSettings(deps, caller));
define(resolver, 'saveSettings', saveSettings, (result) => ({ changed: (result as { changed?: unknown }).changed ?? [] }));
define(resolver, 'getIssueActivity', getIssueActivity);
define(resolver, 'approve', approveRequest, (result) => ({ ledger: (result as { ledger?: unknown }).ledger ?? [] }));
define(resolver, 'reject', rejectRequest, (result) => ({ ledger: (result as { ledger?: unknown }).ledger ?? [] }));
define(resolver, 'revert', revertChange, (result) => ({ ledger: (result as { ledger?: unknown }).ledger ?? [] }));

export const resolverHandler = resolver.getDefinitions();
