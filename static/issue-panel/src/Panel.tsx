import { router, view } from '@forge/bridge';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button, ChainRail, Diff, Icon, Stamp, plural, toolName } from '../../ui-kit/src';
import type { BoardView } from '../../ui-kit/src';
import { api } from '../../app/src/api';
import type { ApprovalDetail, ApprovalItem, EntryView, IssueActivity, Outcome, People } from '../../app/src/api';
import { EntryRecord, entryVerdict, entryWord, railEntry } from '../../app/src/entries';
import { Decide, Expiry } from '../../app/src/pages/ApprovalDetail';
import { Loaded, OutcomeNotice, Person, SampleTag, useNow } from '../../app/src/shared';

/**
 * "Agent activity on this issue". Which issue is decided by the server from the panel's own
 * context, and the server decides what this person may see and do: anyone who can see the
 * issue sees that a change is waiting and the ledger entries; only an approver, or the person
 * who asked, sees what the change is; only an approver can decide or revert.
 */

const ACTIVITY = ['issue-activity'] as const;
/** How many ledger entries the server sends for one issue. */
const ENTRY_LIMIT = 30;

/** The Clearance page, from the ids in this extension's local id. Null if they cannot be read. */
const appPath = (localId: string | undefined): string | null => {
  const ids = /extension\/([0-9a-f]{8}-[0-9a-f-]{27})\/([0-9a-f]{8}-[0-9a-f-]{27})\//.exec(localId ?? '');
  return ids === null ? null : `/jira/apps/${ids[1]}/${ids[2]}`;
};

function OpenInApp({ path, children }: { path: string; children: string }) {
  const context = useQuery({ queryKey: ['context'], queryFn: () => view.getContext(), staleTime: Infinity });
  const base = appPath(context.data?.localId);
  if (base === null) return null;
  return (
    <Button variant="quiet" onClick={() => void router.open(`${base}${path}`).catch(() => undefined)}>
      {children} <Icon name="chevron" />
    </Button>
  );
}

/** The review board's brief, in two lines. The full brief is on the approval page. */
function CompactBrief({ board }: { board: BoardView }) {
  if (board.state !== 'ready') {
    if (board.state === 'off') return null;
    if (board.state === 'unavailable') return <p className="ck-small ck-muted">The review board has no brief for this change.</p>;
    return <p className="ck-small ck-muted">The review board is reading this change. Its brief is advice only.</p>;
  }
  const arbiter = board.brief.arbiter;
  if (!arbiter.ok) return <p className="ck-small ck-muted">The review board gave no recommendation.</p>;
  return (
    <div className="ck-stack sm">
      <div className="ck-row">
        <span className="ck-label">Review board</span>
        <span className="ck-tag ink">Advisory: {arbiter.recommendation}</span>
        {arbiter.clamped && <span className="ck-small ck-muted">lowered by a rule</span>}
      </div>
      <blockquote className="ck-quote">{arbiter.summary}</blockquote>
    </div>
  );
}

function Hold({
  item,
  detail,
  approver,
  people,
  onOutcome,
}: {
  item: ApprovalItem;
  detail: ApprovalDetail | null;
  approver: boolean;
  people: People;
  onOutcome: (outcome: Outcome) => void;
}) {
  return (
    <li className="ck-sheet ck-stack panel-hold">
      <div className="ck-row between top">
        <div className="ck-stack sm">
          <div className="ck-row">
            <strong>{toolName(item.tool)}</strong>
            {item.agentLabel === 'Sample scenario' && <SampleTag />}
          </div>
          <span className="ck-small ck-muted">
            Asked for by <Person id={item.requester} people={people} />. <Expiry at={item.expiresAt} />
          </span>
        </div>
        <Stamp verdict="held" size="sm">
          Held
        </Stamp>
      </div>
      {detail === null ? (
        <p className="ck-muted">A change to this issue is waiting for an approver. What it is is shown only to approvers and to the person who asked for it.</p>
      ) : (
        <>
          <p>
            {detail.reason}
            {detail.rule !== null && <span className="ck-muted"> Rule: {detail.rule}.</span>}
          </p>
          {detail.diff.length === 0 ? (
            <p className="ck-muted">This change cannot be shown as a comparison. Open the full request to see what was asked for.</p>
          ) : (
            detail.diff.map((field) => (
              <div key={field.field} className="ck-stack sm">
                <div className="ck-label">{field.field}</div>
                <Diff before={field.before} after={field.after} />
              </div>
            ))
          )}
          {detail.hits.length > 0 && (
            <div className="ck-row">
              <span className="ck-label">Signals</span>
              {[...new Set(detail.hits.map((hit) => hit.signal))].map((signal) => (
                <span key={signal} className={`ck-tag verdict ${signal.startsWith('payload.') ? 'v-refused' : 'v-held'}`}>
                  <Icon name="alert" /> {signal}
                </span>
              ))}
            </div>
          )}
          {detail.board !== null && <CompactBrief board={detail.board} />}
          {approver && <Decide request={detail} onOutcome={onOutcome} />}
          <div>
            <OpenInApp path={`/approvals/${item.id}`}>Open the full request</OpenInApp>
          </div>
        </>
      )}
    </li>
  );
}

function Entry({ entry, people, approver }: { entry: EntryView; people: People; approver: boolean }) {
  const client = useQueryClient();
  const revert = useMutation({ mutationFn: () => api.revert(entry.seq), onSuccess: () => client.invalidateQueries({ queryKey: ACTIVITY }) });
  // The record opens below the whole rail, so focus goes to it: a keyboard or screen-reader
  // user would otherwise have no sign that anything opened.
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <section ref={box} tabIndex={-1} className="ck-sheet ck-stack panel-entry" aria-label={`Ledger entry ${entry.seq}`}>
      <div className="ck-row">
        <h3 className="ck-heading">Entry #{entry.seq}</h3>
        <Stamp verdict={entryVerdict(entry)} size="sm" enforced={entry.enforced}>
          {entryWord(entry)}
        </Stamp>
        {entry.sample && <SampleTag />}
      </div>
      <EntryRecord entry={entry} people={people} />
      {entry.revert === 'reverted' && (
        <p className="ck-muted">
          <Icon name="undo" /> This change has been reverted.
        </p>
      )}
      {entry.revert === 'available' && approver && (
        <div className="ck-stack sm">
          <div>
            <Button disabled={revert.isPending} onClick={() => revert.mutate()}>
              <Icon name="undo" /> {revert.isPending ? 'Reverting\u{2026}' : 'Revert this change'}
            </Button>
          </div>
          <span className="ck-small ck-muted">Puts the previous value back, unless someone has changed it since.</span>
        </div>
      )}
      <OutcomeNotice outcome={revert.data ?? null} />
      {revert.isError && (
        <OutcomeNotice outcome={{ ok: false, code: 'ERROR', reason: 'The revert did not reach Clearance, so it may not have happened. Reload the issue before trying again.' }} />
      )}
    </section>
  );
}

function Activity({ data }: { data: IssueActivity }) {
  const now = useNow(30_000);
  const [selected, setSelected] = useState<number | null>(null);
  // Kept here, not on the hold: once a hold is decided it leaves the list, and what happened
  // to it (executed, failed, already decided by someone else) must stay on screen.
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const chosen = selected === null ? null : (data.entries.find((entry) => entry.seq === selected) ?? null);

  if (data.pending.length === 0 && data.entries.length === 0) {
    return <p className="ck-muted">No AI agent has tried to change this issue through Clearance.</p>;
  }
  return (
    <div className="ck-stack">
      <OutcomeNotice outcome={outcome} />
      {data.pending.length > 0 && (
        <section className="ck-stack sm" aria-label="Waiting for approval">
          <h2 className="ck-label">Waiting for approval ({data.pending.length})</h2>
          <ul className="ck-stack">
            {data.pending.map((hold) => (
              <Hold key={hold.item.id} item={hold.item} detail={hold.detail} approver={data.approver} people={data.people} onOutcome={setOutcome} />
            ))}
          </ul>
        </section>
      )}
      {data.entries.length > 0 && (
        <section className="ck-stack sm" aria-label="Ledger entries for this issue">
          <h2 className="ck-label">
            Ledger, newest first ({data.entries.length >= ENTRY_LIMIT ? `the newest ${ENTRY_LIMIT} entries` : plural(data.entries.length, 'entry', 'entries')})
          </h2>
          <ChainRail
            entries={data.entries.map((entry) =>
              railEntry(
                entry,
                now,
                <>
                  {entry.revert === 'available' && <span>Can be reverted</span>}
                  {entry.revert === 'reverted' && <span>Reverted</span>}
                </>,
              ),
            )}
            expanded={selected}
            onSelect={(entry) => setSelected((current) => (current === entry.seq ? null : entry.seq))}
          />
          {chosen !== null && <Entry key={chosen.seq} entry={chosen} people={data.people} approver={data.approver} />}
        </section>
      )}
      <div className="ck-row between panel-foot">
        <span>Entries hold who, what and the verdict, never the content of the issue.</span>
        <OpenInApp path="/ledger">Open the ledger</OpenInApp>
      </div>
    </div>
  );
}

export function Panel() {
  const activity = useQuery({ queryKey: ACTIVITY, queryFn: api.getIssueActivity, refetchInterval: 30_000 });
  return (
    <Loaded query={activity} loading="Loading agent activity">
      {(data) => <Activity data={data} />}
    </Loaded>
  );
}
