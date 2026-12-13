import Resolver from '@forge/resolver';
import { describeShape, resolverCaller } from '../actions/context';
import { approveRequest, rejectRequest } from '../pipeline/decide-request';
import type { Caller, PipelineDeps } from '../pipeline/deps';
import { liveDeps } from '../pipeline/live';
import { revertChange } from '../pipeline/revert';
import { createSample, getHome, listMine, setupOptions, setupStep } from './home';
import { getApproval, listApprovals, listChanges, whoAmI } from './views';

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
  run: (deps: PipelineDeps, payload: unknown, caller: Caller | null) => Promise<Outcome>,
  extra: (result: Outcome) => Record<string, unknown> = () => ({}),
): void {
  resolver.define(name, async ({ payload, context }) => {
    const started = Date.now();
    let result: Outcome;
    try {
      result = await run(liveDeps, payload, resolverCaller(context));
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
define(resolver, 'listChanges', (deps, _payload, caller) => listChanges(deps, caller));
define(resolver, 'getHome', (deps, _payload, caller) => getHome(deps, caller));
define(resolver, 'setupOptions', (deps, _payload, caller) => setupOptions(deps, caller));
define(resolver, 'setupStep', setupStep);
define(resolver, 'createSample', createSample, (result) => ({ calls: ((result as { calls?: Array<{ status: string }> }).calls ?? []).map((call) => call.status) }));
define(resolver, 'listMine', (deps, _payload, caller) => listMine(deps, caller));
define(resolver, 'approve', approveRequest, (result) => ({ ledger: (result as { ledger?: unknown }).ledger ?? [] }));
define(resolver, 'reject', rejectRequest, (result) => ({ ledger: (result as { ledger?: unknown }).ledger ?? [] }));
define(resolver, 'revert', revertChange, (result) => ({ ledger: (result as { ledger?: unknown }).ledger ?? [] }));

export const resolverHandler = resolver.getDefinitions();
