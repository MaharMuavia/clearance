import { expect, test } from 'vitest';
import { appendEntry } from '../../src/domain/ledger/append';
import type { LedgerBody, StoredEntry } from '../../src/domain/ledger/chain';
import { verifyChain } from '../../src/domain/ledger/verify';
import { reviewHash } from '../../src/domain/requests/binding';
import type { HoldRequest } from '../../src/domain/requests/model';
import { approveRequest, rejectRequest } from '../../src/pipeline/decide-request';
import type { PipelineDeps } from '../../src/pipeline/deps';
import { runWriteTool } from '../../src/pipeline/run';
import { world } from '../../test/helpers/memory-stores';
import { drain, rng, save, share } from './lib';

/** Protections that can be removed one at a time, to show that the checker notices. */
type Control = 'none' | 'no conditional claim' | 'no reviewed-state check' | 'no payload check' | 'no four-eyes' | 'no review binding';

const ASKED = 'High';
const OTHER_VALUES = ['Low', 'Lowest', 'Highest'];

interface Write { by: string; value: string | undefined; stateAtWrite: string | null; lastRead: string | null; reviewed: string | null; seen: string | null; stepsSinceRead: number; opsSinceRead: string[] }
interface Outcome {
  writes: Write[];
  finalStatus: string;
  chainOk: boolean;
  rejected: boolean;
  recordedFirst: boolean;
}

/** Runs one random schedule. Every storage and Jira call is a point where someone else may run. */
async function schedule(seed: number, control: Control): Promise<Outcome> {
  const random = rng(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const w = world();
  const issue = w.jira.addIssue({ key: 'PROJ-1' });
  const held = await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'priority', value: ASKED }, { accountId: 'alice' });
  if (held.status !== 'held' || held.requestId === null) throw new Error('not held');
  const id = held.requestId;
  w.jira.sessionIsAdmin = true;
  if (control === 'no four-eyes') w.settings = { ...w.settings, fourEyes: false };

  const ready: Array<() => void> = [];
  let step = 0;
  const turn = <T>(run: () => T | Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      ready.push(() => {
        try {
          Promise.resolve(run()).then(resolve, reject);
        } catch (error) {
          reject(error);
        }
      });
    });

  const writes: Write[] = [];
  let recordedFirst = true;

  function person(name: string) {
    let lastRead: string | null = null;
    let readStep = 0;
    /** Whether this person's current call has read the issue since it loaded the request. */
    let readSinceLoad = false;
    let seen: string | null = null;
    /** The fingerprint the page sends back with Approve. */
    let seenHash = '';
    /** The reviewed state as this call loaded it from the store, before any control interferes. */
    let reviewed: string | null = null;
    let ops: string[] = [];
    const yielding = <T extends object>(target: T, label: string, special: Record<string, (args: never[], run: () => unknown) => unknown> = {}): T =>
      new Proxy(target, {
        get(object, key) {
          const value = Reflect.get(object, key) as unknown;
          if (typeof value !== 'function') return value;
          return (...args: never[]) =>
            turn(() => {
              const run = (): unknown => (value as (...a: never[]) => unknown).apply(object, args);
              const handler = special[String(key)];
              const result = handler === undefined ? run() : handler(args, run);
              if (String(key) !== 'getIssue') ops.push(`${label}.${String(key)}`);
              return result;
            });
        },
      });

    const jira = yielding(w.jira, 'jira', {
      getIssue: (_args, run) => {
        lastRead = issue.priority;
        readSinceLoad = true;
        readStep = step;
        ops = [];
        return run();
      },
      setFields: (args, run) => {
        const changes = args[2] as unknown as { priority?: { name: string } };
        if (!w.entries.some((entry) => entry.event === 'approval' && entry.requestId === id)) recordedFirst = false;
        writes.push({ by: name, value: changes.priority?.name, stateAtWrite: issue.priority, lastRead, reviewed, seen, stepsSinceRead: step - readStep, opsSinceRead: [...ops] });
        return run();
      },
    });
    const requests = yielding(w.deps.requests, 'requests', {
      get: async (_args, run) => {
        const request = (await run()) as HoldRequest | null;
        if (request === null) return null;
        readSinceLoad = false;
        reviewed = (request.before as { priority?: string }).priority ?? null;
        if (control === 'no payload check') {
          const { payloadHash, parseToolCall } = await import('../../src/domain/tools/catalog');
          const parsed = parseToolCall('update-field', request.inputs);
          if (parsed.ok) request.payloadHash = payloadHash(parsed.call);
        }
        if (control === 'no reviewed-state check') {
          // From the read of the issue on, the stored state always seems to match it.
          const stored = request.before;
          Object.defineProperty(request, 'before', { get: () => (readSinceLoad ? { priority: lastRead } : stored) });
        }
        return request;
      },
      transition: async (args, run) => {
        const ok = (await run()) as boolean;
        return control === 'no conditional claim' && (args[2] as unknown as string) === 'approved' ? true : ok;
      },
    });
    const ledger = {
      ...w.deps.ledger,
      append: (body: LedgerBody) =>
        appendEntry(
          {
            head: () => {
              ops.push('ledger.head');
              return turn(() => {
                const last = w.entries.at(-1);
                return last === undefined ? null : { seq: last.seq, hash: last.hash };
              });
            },
            insert: (entry: StoredEntry) => {
              ops.push('ledger.insert');
              return turn(() => {
                if (w.entries.some((item) => item.seq === entry.seq)) return false;
                w.entries.push(entry);
                return true;
              });
            },
          },
          body,
          { wait: () => turn(() => undefined) },
        ),
    };
    const deps: PipelineDeps = { ...w.deps, jira, requests, ledger };
    /** Opening the page: the person sees the state the request holds at that moment. */
    const look = () =>
      turn(() => {
        const shown = w.requests.get(id);
        seen = (shown?.before as { priority?: string } | undefined)?.priority ?? null;
        seenHash = shown === undefined ? '' : reviewHash(shown);
      });
    return { deps, look, seenHash: () => seenHash };
  }

  const approver = async (name: string): Promise<void> => {
    const { deps, look, seenHash } = person(name);
    await look();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await turn(() => undefined); // time spent reading the page
      // Without review binding the page's fingerprint means nothing: the current one is sent instead.
      const current = w.requests.get(id);
      const seen = control === 'no review binding' && current !== undefined ? reviewHash(current) : seenHash();
      const result = await approveRequest(deps, { requestId: id, note: 'ok', seen }, { accountId: name });
      if (result.code !== 'TARGET_CHANGED' && result.code !== 'STALE_VIEW') return;
      await look();
    }
  };
  let rejected = false;
  const rejecter = async (): Promise<void> => {
    const { deps, look } = person('dave');
    await look();
    await turn(() => undefined);
    rejected = (await rejectRequest(deps, { requestId: id, note: 'no' }, { accountId: 'dave' })).ok;
  };
  const editor = async (edits: number): Promise<void> => {
    for (let i = 0; i < edits; i += 1) {
      for (let pause = Math.floor(random() * 12); pause > 0; pause -= 1) await turn(() => undefined);
      await turn(() => {
        issue.priority = pick(OTHER_VALUES.filter((value) => value !== issue.priority));
      });
    }
  };
  const tamperer = async (): Promise<void> => {
    for (let pause = Math.floor(random() * 12); pause > 0; pause -= 1) await turn(() => undefined);
    await turn(() => {
      const request = w.requests.get(id);
      if (request !== undefined) request.inputs = { ...request.inputs, value: 'Lowest' };
    });
  };

  const people = [approver('bob'), approver('carol'), approver('alice'), editor(Math.floor(random() * 3))];
  if (random() < 0.3) people.push(rejecter());
  if (random() < 0.2) people.push(tamperer());
  let done = false;
  const all = Promise.all(people).then(() => {
    done = true;
  });
  for (;;) {
    await drain();
    if (done) break;
    if (ready.length === 0) throw new Error('deadlock');
    step += 1;
    const [next] = ready.splice(Math.floor(random() * ready.length), 1);
    next?.();
  }
  await all;
  return { writes, finalStatus: w.requests.get(id)?.status ?? 'missing', chainOk: verifyChain(w.entries).ok, rejected, recordedFirst };
}

async function runAll(schedules: number, control: Control) {
  const count = {
    executedTwice: 0, changedPayload: 0, selfApproved: 0, overReviewedState: 0, executedAndRejected: 0, writtenBeforeRecorded: 0, chainBroken: 0,
    approverNeverSawState: 0, editInGap: 0,
  };
  let executed = 0;
  let maxSteps = 0;
  const gapOps = new Map<string, number>();
  for (let seed = 1; seed <= schedules; seed += 1) {
    const { writes, chainOk, rejected, recordedFirst } = await schedule(seed, control);
    if (writes.length > 0) executed += 1;
    if (writes.length > 1) count.executedTwice += 1;
    if (writes.some((write) => write.value !== ASKED)) count.changedPayload += 1;
    if (writes.some((write) => write.by === 'alice')) count.selfApproved += 1;
    // The final read must match the state stored as reviewed. Measured the same way for every version.
    if (writes.some((write) => write.lastRead !== write.reviewed)) count.overReviewedState += 1;
    if (writes.length > 0 && rejected) count.executedAndRejected += 1;
    if (!recordedFirst) count.writtenBeforeRecorded += 1;
    if (!chainOk) count.chainBroken += 1;
    if (writes.some((write) => write.lastRead !== write.seen)) count.approverNeverSawState += 1;
    if (writes.some((write) => write.stateAtWrite !== write.lastRead)) count.editInGap += 1;
    for (const write of writes) {
      maxSteps = Math.max(maxSteps, write.stepsSinceRead);
      const key = write.opsSinceRead.join(' > ');
      gapOps.set(key, (gapOps.get(key) ?? 0) + 1);
    }
  }
  return { control, schedules, executed, count, editInGapShare: share(count.editInGap, executed), neverSawShare: share(count.approverNeverSawState, executed), callsBetweenReadAndWrite: [...gapOps].sort((a, b) => b[1] - a[1]).slice(0, 3) };
}

test('E4 smoke: one schedule is repeatable', async () => {
  expect(await schedule(7, 'none')).toEqual(await schedule(7, 'none'));
});

test('E4 the shortest case of approving an unseen state', async () => {
  const w = world();
  const issue = w.jira.addIssue({ key: 'PROJ-1' });
  const held = await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'priority', value: ASKED }, { accountId: 'alice' });
  w.jira.sessionIsAdmin = true;
  const id = held.requestId as string;
  const shown = w.requests.get(id) as HoldRequest; // both open the page
  const bobSees = shown.before;
  const carolSees = shown.before;
  const pageHash = reviewHash(shown);
  issue.priority = 'Lowest'; // someone edits the issue
  const bob = await approveRequest(w.deps, { requestId: id, note: 'ok', seen: pageHash }, { accountId: 'bob' });
  const carol = await approveRequest(w.deps, { requestId: id, note: 'ok', seen: pageHash }, { accountId: 'carol' }); // page not reloaded
  save('e4-unseen-state', { bobSees, carolSees, stateWhenCarolApproved: 'Lowest', bob: bob.code, carol: carol.code });
});

test('E4 approval under concurrency', async () => {
  const results = [await runAll(Number(process.env["E4_N"] ?? 20_000), 'none')];
  for (const control of ['no conditional claim', 'no reviewed-state check', 'no payload check', 'no four-eyes', 'no review binding'] as const) results.push(await runAll(2_000, control));
  save('e4-approval', results);
});
