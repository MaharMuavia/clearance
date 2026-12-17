import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { EmptyState, ErrorState, LoadingState, NoPermission, Notice, Tip, shortId } from '../../ui-kit/src';
import type { Outcome, People, Refusal } from './api';

/** Pieces every page uses. */

const DENIED = new Set(['NOT_APPROVER', 'NOT_ADMIN']);

/**
 * A query's states: loading, failed, refused by the server, not there, and loaded.
 *
 * A refresh that fails does not take the page away. What was loaded stays on screen, with
 * whatever the person has typed into it, under a line saying it may be out of date.
 */
export function Loaded<T extends { ok: true }>({ query, children, loading }: { query: UseQueryResult<T | Refusal>; children: (data: T) => ReactNode; loading?: string }) {
  const retry = () => void query.refetch();
  const data = query.data;
  if (data === undefined) {
    if (query.isError) {
      return <ErrorState reason={query.error instanceof Error ? query.error.message : 'The request did not complete.'} onRetry={retry} busy={query.isFetching} />;
    }
    return <LoadingState {...(loading === undefined ? {} : { label: loading })} />;
  }
  if (!data.ok) {
    if (DENIED.has(data.code)) return <NoPermission>{data.reason}</NoPermission>;
    if (data.code === 'NOT_FOUND') return <EmptyState title="Nothing here">{data.reason}</EmptyState>;
    return <ErrorState reason={data.reason} onRetry={retry} busy={query.isFetching} />;
  }
  return (
    <>
      {query.isError && (
        <Notice tone="held" icon="alert">
          This could not be refreshed just now, so it may be out of date.{' '}
          <button type="button" className="ck-link" onClick={retry} disabled={query.isFetching}>
            {query.isFetching ? 'Trying again' : 'Try again'}
          </button>
        </Notice>
      )}
      {children(data)}
    </>
  );
}

/** A person by name when Jira gave one, by a short id when it did not. The full id is in the tooltip. */
export function Person({ id, people }: { id: string; people: People }) {
  if (id === 'system') return <span>Clearance</span>;
  const name = people[id];
  return (
    <Tip text={`Account ${id}`}>
      <span tabIndex={0} role="note" aria-label={`${name ?? shortId(id)}, account ${id}`} className={name === undefined ? 'ck-mono' : undefined}>
        {name ?? shortId(id)}
      </span>
    </Tip>
  );
}

export const SampleTag = () => <span className="ck-tag ink">Sample</span>;

/** The current time, refreshed on a timer, for ages and countdowns. */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

const show = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2));

/**
 * What the server said after an approve, reject or revert. It takes focus when it appears:
 * the button that was pressed is often gone by then, and the result may be far from it.
 */
export function OutcomeNotice({ outcome }: { outcome: Outcome | null }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (outcome !== null) box.current?.focus();
  }, [outcome]);
  if (outcome === null) return null;
  return (
    <div ref={box} tabIndex={-1} className="ck-outcome">
      <OutcomeText outcome={outcome} />
    </div>
  );
}

function OutcomeText({ outcome }: { outcome: Outcome }) {
  if (outcome.code === 'TARGET_CHANGED') {
    return (
      <Notice tone="held" icon="alert">
        <strong>Target changed, review again.</strong> {outcome.reason}
        {outcome.changedFields !== undefined && outcome.changedFields.length > 0 && (
          <>
            {' '}
            Changed: <span className="ck-mono">{outcome.changedFields.join(', ')}</span>.
          </>
        )}{' '}
        Nothing was executed. The comparison below now shows the issue as it is.
      </Notice>
    );
  }
  if (outcome.code === 'STALE_VIEW') {
    return (
      <Notice tone="held" icon="alert">
        <strong>Changed since you opened it, look again.</strong> {outcome.reason} The page below now shows the request as it is.
      </Notice>
    );
  }
  return (
    <Notice tone={outcome.ok ? 'cleared' : 'refused'} icon={outcome.ok ? 'check' : 'alert'}>
      {outcome.reason}
      {outcome.code === 'REVERT_CONFLICT' && (
        <dl className="ck-form">
          <dt className="ck-label">The agent wrote</dt>
          <dd>
            <pre className="ck-quote">{show(outcome.expected)}</pre>
          </dd>
          <dt className="ck-label">The issue holds now</dt>
          <dd>
            <pre className="ck-quote">{show(outcome.current)}</pre>
          </dd>
        </dl>
      )}
    </Notice>
  );
}
