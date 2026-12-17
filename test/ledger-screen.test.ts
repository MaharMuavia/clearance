import { beforeEach, describe, expect, it } from 'vitest';
import { outcomeOf } from '../src/domain/ledger/outcome';
import { parseSince } from '../src/domain/ledger/since';
import { queryLedgerTool, verifyChainTool } from '../src/pipeline/audit';
import { approveRequest } from '../src/pipeline/decide-request';
import { revertChange } from '../src/pipeline/revert';
import { runWriteTool } from '../src/pipeline/run';
import { checkCheckpoint, ledgerMeta, queryLedger, verifyChainNow } from '../src/resolvers/ledger';
import { toCsv } from '../static/ui-kit/src/csv';
import { T0, world } from './helpers/memory-stores';
import { seenNow } from './helpers/review';
import type { World } from './helpers/memory-stores';

const ALICE = { accountId: 'acc-alice' };
const BOB = { accountId: 'acc-bob' };
const CAROL = { accountId: 'acc-carol' };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let w: World;
/** The request id of the held summary change on PROJ-1. */
let heldId: string;

beforeEach(async () => {
  w = world();
  w.jira.addIssue({ key: 'PROJ-1' });
  // A project the person in the session cannot see.
  w.jira.addIssue({ key: 'HID-1' });
  w.jira.people.set('acc-alice', 'Alice Example');

  await runWriteTool(w.deps, 'add-comment', { issueKey: 'PROJ-1', body: 'First.', agentLabel: 'Triage bot' }, ALICE);
  w.clock.now += HOUR;
  await runWriteTool(w.deps, 'add-label', { issueKey: 'HID-1', label: 'triaged' }, BOB);
  w.clock.now += HOUR;
  const held = await runWriteTool(w.deps, 'update-field', { issueKey: 'PROJ-1', field: 'summary', value: 'Checkout is down' }, ALICE);
  heldId = held.requestId as string;
  w.clock.now += HOUR;
});

const admin = (on: boolean) => {
  w.jira.sessionIsAdmin = on;
};

describe('reading the ledger', () => {
  it('gives an approver every entry, newest first, with the whole record', async () => {
    admin(true);
    const page = await queryLedger(w.deps, {}, BOB);
    if (!page.ok) throw new Error(page.reason);
    expect(page.entries.map((entry) => entry.seq)).toEqual([5, 4, 3, 2, 1]);
    expect(page.next).toBeNull();
    const first = page.entries.at(-1);
    expect(first).toMatchObject({ seq: 1, event: 'decision', decision: 'cleared', tool: 'add-comment', project: 'PROJ', issue: 'PROJ-1', actor: 'acc-alice', agentLabel: 'Triage bot', sample: false });
    expect(first?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(page.entries[3]?.prevHash).toBe(first?.hash);
    expect(first?.rule).toBe(w.rules.find((stored) => stored.rule.id === first?.ruleId)?.rule.name);
    expect(page.people).toMatchObject({ 'acc-alice': 'Alice Example' });
  });

  it('pages backwards by seq', async () => {
    admin(true);
    const first = await queryLedger(w.deps, { limit: 2 }, BOB);
    if (!first.ok) throw new Error(first.reason);
    expect(first.entries.map((entry) => entry.seq)).toEqual([5, 4]);
    expect(first.next).toBe(4);
    const second = await queryLedger(w.deps, { limit: 2, beforeSeq: first.next }, BOB);
    if (!second.ok) throw new Error(second.reason);
    expect(second.entries.map((entry) => entry.seq)).toEqual([3, 2]);
    const last = await queryLedger(w.deps, { limit: 2, beforeSeq: second.next }, BOB);
    expect(last).toMatchObject({ ok: true, next: null });
  });

  it('filters by project, caller, tool, verdict and time', async () => {
    admin(true);
    const seqs = async (filter: Record<string, unknown>) => {
      const page = await queryLedger(w.deps, filter, BOB);
      if (!page.ok) throw new Error(page.reason);
      return page.entries.map((entry) => entry.seq);
    };
    expect(await seqs({ project: 'HID' })).toEqual([4, 3]);
    expect(await seqs({ actor: 'acc-bob' })).toEqual([4, 3]);
    expect(await seqs({ tool: 'update-field' })).toEqual([5]);
    expect(await seqs({ decision: 'cleared' })).toEqual([3, 1]);
    expect(await seqs({ event: 'execution' })).toEqual([4, 2]);
    expect(await seqs({ from: T0 + HOUR })).toEqual([5, 4, 3]);
    expect(await seqs({ from: T0 + HOUR, to: T0 + 2 * HOUR })).toEqual([4, 3]);
  });

  it('rejects a filter it does not know', async () => {
    admin(true);
    expect(await queryLedger(w.deps, { tool: 'drop-table' }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await queryLedger(w.deps, { sql: '1=1' }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('gives everyone else only the entries of projects they can browse', async () => {
    const page = await queryLedger(w.deps, {}, CAROL);
    if (!page.ok) throw new Error(page.reason);
    expect(page.entries.map((entry) => entry.project)).toEqual(['PROJ', 'PROJ', 'PROJ']);
    expect(await queryLedger(w.deps, { project: 'HID' }, CAROL)).toMatchObject({ ok: true, entries: [] });
    expect(await ledgerMeta(w.deps, CAROL)).toMatchObject({ ok: true, scope: 'projects', canVerify: false });
  });

  it('never shows settings or rule changes to someone who is not an approver', async () => {
    w.entries.length = 0;
    await w.deps.ledger.append({
      ts: T0,
      event: 'settings-change',
      actor: 'acc-alice',
      approver: null,
      agentLabel: null,
      tool: null,
      target: { project: null, issue: null },
      decision: null,
      enforced: true,
      ruleId: null,
      requestId: null,
      payloadHash: null,
      refSeq: null,
      detail: {},
    });
    expect(await queryLedger(w.deps, {}, CAROL)).toMatchObject({ ok: true, entries: [] });
    admin(true);
    expect(await queryLedger(w.deps, {}, BOB)).toMatchObject({ ok: true, entries: [{ event: 'settings-change' }] });
  });

  it('marks which executed changes an approver can still revert', async () => {
    admin(true);
    const before = await queryLedger(w.deps, { event: 'execution' }, BOB);
    if (!before.ok) throw new Error(before.reason);
    expect(before.entries.map((entry) => [entry.seq, entry.revert])).toEqual([
      [4, 'available'],
      [2, 'available'],
    ]);
    expect(await revertChange(w.deps, { seq: 4 }, BOB)).toMatchObject({ ok: true, code: 'REVERTED' });
    const after = await queryLedger(w.deps, { event: 'execution' }, BOB);
    if (!after.ok) throw new Error(after.reason);
    expect(after.entries.find((entry) => entry.seq === 4)?.revert).toBe('reverted');
    // The entry that records how the revert went is not itself something to revert.
    expect(after.entries[0]).toMatchObject({ event: 'execution', revert: 'none' });
  });

  it('says how each execution went, and tells a revert apart from a change', async () => {
    admin(true);
    expect(await revertChange(w.deps, { seq: 4 }, BOB)).toMatchObject({ ok: true, code: 'REVERTED' });
    const page = await queryLedger(w.deps, {}, BOB);
    if (!page.ok) throw new Error(page.reason);
    const outcomes = page.entries.map((entry) => [entry.event, entry.outcome]);
    expect(outcomes[0]).toEqual(['execution', 'revert-done']);
    expect(outcomes[1]).toEqual(['revert', null]);
    expect(page.entries.find((entry) => entry.seq === 4)?.outcome).toBe('done');
    expect(page.entries.find((entry) => entry.seq === 1)?.outcome).toBeNull();
  });

  it('keeps the payload hash from someone who is not an approver', async () => {
    // The hash of a held change with few possible values (a status, a priority) can be guessed back.
    const mine = await queryLedger(w.deps, {}, CAROL);
    if (!mine.ok) throw new Error(mine.reason);
    expect(mine.entries.length).toBeGreaterThan(0);
    expect(mine.entries.every((entry) => entry.payloadHash === null)).toBe(true);
    admin(true);
    const all = await queryLedger(w.deps, {}, BOB);
    if (!all.ok) throw new Error(all.reason);
    expect(all.entries.at(-1)?.payloadHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does not offer a revert to someone who may not revert', async () => {
    const page = await queryLedger(w.deps, { event: 'execution' }, CAROL);
    if (!page.ok) throw new Error(page.reason);
    expect(page.entries.every((entry) => entry.revert === 'none')).toBe(true);
  });
});

describe('how an execution went', () => {
  it('is nothing for an entry that is not an execution', () => {
    expect(outcomeOf('decision', { ok: true })).toBeNull();
    expect(outcomeOf('revert', { revert: true })).toBeNull();
  });

  it('is done or failed for a change', () => {
    expect(outcomeOf('execution', { ok: true, issueKey: 'PROJ-1' })).toBe('done');
    expect(outcomeOf('execution', { ok: false, status: 500, error: 'JIRA_ERROR' })).toBe('failed');
    // An execution that does not say it worked did not work.
    expect(outcomeOf('execution', {})).toBe('failed');
  });

  it('is its own pair of words for the entry that records a revert', () => {
    expect(outcomeOf('execution', { ok: true, revert: true })).toBe('revert-done');
    expect(outcomeOf('execution', { ok: false, error: 'TARGET_CHANGED', revert: true })).toBe('revert-failed');
  });
});

describe('verifying the chain from the Ledger page', () => {
  it('walks the chain, records the check and hands back a checkpoint', async () => {
    admin(true);
    const result = await verifyChainNow(w.deps, BOB);
    if (!result.ok) throw new Error(result.reason);
    expect(result).toMatchObject({ code: 'INTACT', checked: 5, break: null, at: w.clock.now });
    expect(result.checkpoint).toEqual({ seq: 5, hash: w.entries[4]?.hash, ts: w.clock.now });
    expect(w.lastCheck).toMatchObject({ ok: true, checked: 5, headSeq: 5, triggeredBy: 'acc-bob' });
    expect(await ledgerMeta(w.deps, BOB)).toMatchObject({ ok: true, scope: 'all', canVerify: true, lastCheck: { ok: true, checked: 5 } });
  });

  it('names the entry where an edited row breaks the chain', async () => {
    admin(true);
    const edited = w.entries[2];
    if (edited === undefined) throw new Error('no entry');
    edited.decision = 'refused';
    expect(await verifyChainNow(w.deps, BOB)).toMatchObject({ ok: true, code: 'BROKEN', checkpoint: null, break: { seq: 3, reason: 'hash-mismatch' } });
    expect(w.lastCheck).toMatchObject({ ok: false, breakSeq: 3 });
  });

  it('compares a saved checkpoint with what is stored now', async () => {
    admin(true);
    const verified = await verifyChainNow(w.deps, BOB);
    if (!verified.ok || verified.checkpoint === null) throw new Error('no checkpoint');
    expect(await checkCheckpoint(w.deps, { checkpoint: verified.checkpoint }, BOB)).toMatchObject({ ok: true, code: 'MATCH', seq: 5 });
    expect(await checkCheckpoint(w.deps, { checkpoint: { ...verified.checkpoint, hash: 'f'.repeat(64) } }, BOB)).toMatchObject({ ok: true, code: 'MISMATCH' });
    expect(await checkCheckpoint(w.deps, { checkpoint: { ...verified.checkpoint, seq: 99 } }, BOB)).toMatchObject({ ok: true, code: 'MISSING' });
    expect(await checkCheckpoint(w.deps, { checkpoint: { seq: 'five' } }, BOB)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('is for approvers and admins', async () => {
    expect(await verifyChainNow(w.deps, CAROL)).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
    expect(await checkCheckpoint(w.deps, { checkpoint: { seq: 1, hash: '0'.repeat(64), ts: 0 } }, CAROL)).toMatchObject({ ok: false, code: 'NOT_APPROVER' });
    expect(w.lastCheck).toBeNull();
  });
});

describe('how far back the Auditor looks', () => {
  it('defaults to seven days', () => {
    expect(parseSince(undefined, T0)).toEqual({ ok: true, since: T0 - 7 * DAY });
    expect(parseSince('  ', T0)).toEqual({ ok: true, since: T0 - 7 * DAY });
  });

  it('reads days, hours and dates', () => {
    expect(parseSince('3d', T0)).toEqual({ ok: true, since: T0 - 3 * DAY });
    expect(parseSince('36h', T0)).toEqual({ ok: true, since: T0 - 36 * HOUR });
    expect(parseSince('2026-12-01', T0)).toEqual({ ok: true, since: Date.UTC(2026, 11, 1) });
    expect(parseSince('2026-12-14T10:00:00Z', T0)).toEqual({ ok: true, since: Date.UTC(2026, 11, 14, 10) });
  });

  it('refuses what it cannot read and anything in the future', () => {
    expect(parseSince('last tuesday', T0).ok).toBe(false);
    expect(parseSince('0d', T0).ok).toBe(false);
    expect(parseSince('2027-01-01', T0).ok).toBe(false);
  });
});

describe('the Auditor tools', () => {
  it('answers what agents changed in a project, from real rows', async () => {
    admin(true);
    await approveRequest(w.deps, { requestId: heldId, note: 'Fine.', seen: seenNow(w, heldId) }, BOB);
    const result = await queryLedgerTool(w.deps, { project: 'proj', since: '7d' }, BOB);
    expect(result).toMatchObject({ status: 'ok', scope: 'all', count: 5, truncated: false });
    expect(result.summary).toMatchObject({ cleared: 1, held: 1, refused: 0, executedChanges: 2 });
    expect(result.entries.every((entry) => entry.project === 'PROJ')).toBe(true);
    expect(result.entries.at(-1)).toMatchObject({ seq: 1, event: 'decision', decision: 'cleared', tool: 'add-comment', issue: 'PROJ-1', actor: 'Alice Example', agentLabel: 'Triage bot' });
    expect(result.entries[0]?.at).toMatch(/^2026-12-15T/);
    expect(JSON.stringify(result)).not.toContain('Checkout is down');
  });

  it('filters by tool and verdict', async () => {
    admin(true);
    expect(await queryLedgerTool(w.deps, { tool: 'add-label' }, BOB)).toMatchObject({ status: 'ok', count: 2 });
    expect(await queryLedgerTool(w.deps, { decision: 'held' }, BOB)).toMatchObject({ status: 'ok', count: 1, entries: [{ seq: 5 }] });
    expect(await queryLedgerTool(w.deps, { actor: 'acc-bob', since: '1h' }, BOB)).toMatchObject({ status: 'ok', count: 0 });
  });

  it('treats empty inputs from the model as absent', async () => {
    admin(true);
    expect(await queryLedgerTool(w.deps, { project: '', actor: ' ', tool: '', decision: '', since: '' }, BOB)).toMatchObject({ status: 'ok', count: 5 });
  });

  it('explains an input it cannot use instead of guessing', async () => {
    admin(true);
    const bad = await queryLedgerTool(w.deps, { tool: 'everything' }, BOB);
    expect(bad).toMatchObject({ status: 'invalid', count: 0, entries: [] });
    expect(bad.next).toMatch(/add-comment/);
    expect(await queryLedgerTool(w.deps, { since: 'whenever' }, BOB)).toMatchObject({ status: 'invalid' });
  });

  it('shows someone who is not an approver only projects they can browse', async () => {
    const result = await queryLedgerTool(w.deps, {}, CAROL);
    expect(result).toMatchObject({ status: 'ok', scope: 'your-projects', count: 3 });
    expect(await queryLedgerTool(w.deps, { project: 'HID' }, CAROL)).toMatchObject({ status: 'ok', count: 0 });
  });

  it('refuses a caller it cannot identify', async () => {
    expect(await queryLedgerTool(w.deps, {}, null)).toMatchObject({ status: 'error', count: 0 });
    expect(await verifyChainTool(w.deps, {}, null)).toMatchObject({ status: 'error' });
  });

  it('verifies the chain for an approver and records the check', async () => {
    admin(true);
    expect(await verifyChainTool(w.deps, {}, BOB)).toMatchObject({ status: 'intact', checked: 5, headSeq: 5, fresh: true });
    expect(w.lastCheck).toMatchObject({ ok: true, triggeredBy: 'acc-bob' });
  });

  it('tells everyone else whether the latest recorded check passed and when, and nothing more', async () => {
    expect(await verifyChainTool(w.deps, {}, CAROL)).toMatchObject({ status: 'unknown', fresh: false });
    admin(true);
    await verifyChainTool(w.deps, {}, BOB);
    admin(false);
    const seen = await verifyChainTool(w.deps, {}, CAROL);
    expect(seen).toMatchObject({ status: 'intact', fresh: false });
    expect(seen.checkedAt).not.toBeNull();
    // How long the ledger is, and where a break is, are for approvers: the page keeps them back too.
    expect(seen).toMatchObject({ checked: null, headSeq: null, breakSeq: null, breakReason: null });
  });
});

describe('the CSV export', () => {
  it('writes a header and one line per row', () => {
    expect(toCsv(['seq', 'event'], [[1, 'decision'], [2, 'execution']])).toBe('seq,event\r\n1,decision\r\n2,execution\r\n');
  });

  it('quotes commas, quotes and line breaks', () => {
    expect(toCsv(['a'], [['x,y'], ['say "hi"'], ['two\nlines']])).toBe('a\r\n"x,y"\r\n"say ""hi"""\r\n"two\nlines"\r\n');
  });

  it('writes nothing for an empty value', () => {
    expect(toCsv(['a', 'b'], [[null, undefined]])).toBe('a,b\r\n,\r\n');
  });

  it('keeps a spreadsheet from running a cell as a formula', () => {
    expect(toCsv(['a'], [['=1+1'], ['+x'], ['-x'], ['@x'], [-5]])).toBe("a\r\n'=1+1\r\n'+x\r\n'-x\r\n'@x\r\n-5\r\n");
  });
});
