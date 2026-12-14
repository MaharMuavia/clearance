import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, EmptyState, Icon, Segmented, Stamp, Table, ago, plural, span, statusStamp, toolName, when } from '../../../ui-kit/src';
import { api, SAMPLE_LABEL } from '../api';
import type { ApprovalItem, Filter, People } from '../api';
import { Link, useNav } from '../router';
import { Loaded, Person, SampleTag, useNow } from '../shared';

/** The approvals queue: what is waiting, what was decided, what ran out of time. */

/** How many requests the server sends for one filter. */
const LIST_LIMIT = 50;

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'decided', label: 'Decided' },
  { value: 'expired', label: 'Expired' },
];

const EMPTY: Record<Filter, { title: string; text: string }> = {
  pending: { title: 'Nothing is waiting', text: 'When a rule holds an agent\u{2019}s change, it appears here for a decision.' },
  decided: { title: 'No decisions yet', text: 'Approved and rejected changes are listed here.' },
  expired: { title: 'Nothing has expired', text: 'A held change that nobody decides in time is closed and listed here. It is never executed.' },
};

/** Rows of a list of held changes. Used by the queue and by My requests. */
export function RequestRows({ items, people, now, showRequester }: { items: readonly ApprovalItem[]; people: People; now: number; showRequester: boolean }) {
  const { go } = useNav();
  return (
    <>
      {items.map((item) => {
        const stamp = statusStamp(item.status);
        const target = item.issueKey ?? item.projectKey;
        return (
          <tr key={item.id} className="clickable" onClick={() => go(`/approvals/${item.id}`)}>
            <td>
              <Stamp verdict={stamp.verdict} size="sm">
                {stamp.word}
              </Stamp>
            </td>
            <td>
              <Link to={`/approvals/${item.id}`} className="ck-link" label={`${toolName(item.tool)} on ${target}, ${stamp.word}`}>
                {toolName(item.tool)}
              </Link>
              {item.agentLabel === SAMPLE_LABEL && (
                <>
                  {' '}
                  <SampleTag />
                </>
              )}
              <div className="ck-small ck-muted">{item.reason}</div>
            </td>
            <td className="ck-mono">{target}</td>
            {showRequester && (
              <td>
                <Person id={item.requester} people={people} />
              </td>
            )}
            <td>{ago(item.createdAt, now)}</td>
            <td>
              {item.status === 'pending' ? (
                <>Expires in {span(item.expiresAt - now)}</>
              ) : item.decidedAt !== null ? (
                <>Decided {when(item.decidedAt)}</>
              ) : (
                <>Expired {when(item.expiresAt)}</>
              )}
            </td>
            <td className="num">{item.signals.length > 0 ? plural(item.signals.length, 'signal') : <span className="ck-muted">None</span>}</td>
          </tr>
        );
      })}
    </>
  );
}

export const requestHead = (showRequester: boolean): Array<{ label: string; numeric?: boolean }> => [
  { label: 'Stamp' },
  { label: 'Change' },
  { label: 'Target' },
  ...(showRequester ? [{ label: 'Requester' }] : []),
  { label: 'Age' },
  { label: 'Deadline' },
  { label: 'Signals', numeric: true },
];

export function Approvals() {
  const [filter, setFilter] = useState<Filter>('pending');
  const now = useNow(30_000);
  const list = useQuery({ queryKey: ['approvals', filter], queryFn: () => api.listApprovals(filter), refetchInterval: 20_000 });

  return (
    <div className="ck-stack lg">
      <header className="ck-row between">
        <h1 className="ck-title">Approvals</h1>
        <div className="ck-row">
          <Segmented label="Show" value={filter} onChange={setFilter} options={FILTERS} />
          <Button variant="quiet" onClick={() => void list.refetch()} disabled={list.isFetching} aria-label="Refresh">
            <Icon name="refresh" />
          </Button>
        </div>
      </header>
      <Loaded query={list} loading="Loading the queue">
        {(data) =>
          data.items.length === 0 ? (
            <EmptyState title={EMPTY[filter].title}>{EMPTY[filter].text}</EmptyState>
          ) : (
            <>
              <div className="ck-sheet flush">
                <Table caption={`${filter} held changes`} head={requestHead(true)}>
                  <RequestRows items={data.items} people={data.people} now={now} showRequester />
                </Table>
              </div>
              {data.items.length >= LIST_LIMIT && <p className="ck-small ck-muted">Showing the newest {LIST_LIMIT}. Older ones are in the ledger.</p>}
            </>
          )
        }
      </Loaded>
    </div>
  );
}
