import type { ReactNode } from 'react';
import { ago, decisionVerdict, toolName, when } from '../../ui-kit/src';
import type { ChainEntry, Verdict } from '../../ui-kit/src';
import type { EntryView, ExecOutcome, People } from './api';
import { Person, SampleTag } from './shared';

/** How a ledger entry reads: its word, its verdict colour, its place on the chain rail. */

type Core = Pick<EntryView, 'event' | 'decision' | 'enforced' | 'outcome'>;
type RailEntry = Core & Pick<EntryView, 'seq' | 'ts' | 'hash' | 'prevHash' | 'refSeq' | 'tool' | 'issue' | 'project' | 'sample'>;

export const EVENT_WORDS: Record<string, string> = {
  decision: 'Decision',
  approval: 'Approved',
  rejection: 'Rejected',
  execution: 'Executed',
  expiry: 'Expired',
  'target-changed': 'Target changed',
  revert: 'Reverted',
  'policy-change': 'Rules changed',
  'settings-change': 'Setting changed',
};

/**
 * An execution entry records a change that was made, a change Jira would not make, or how a
 * revert went. Only the first reads as "Executed".
 */
const OUTCOME_WORDS: Record<ExecOutcome, string> = {
  done: 'Executed',
  failed: 'Failed',
  'revert-done': 'Revert applied',
  'revert-failed': 'Revert failed',
};

const OUTCOME_VERDICTS: Record<ExecOutcome, Verdict> = {
  done: 'cleared',
  failed: 'refused',
  'revert-done': 'neutral',
  'revert-failed': 'refused',
};

export function entryVerdict(entry: Core): Verdict {
  if (entry.event === 'decision') return decisionVerdict(entry.decision);
  if (entry.outcome !== null) return OUTCOME_VERDICTS[entry.outcome];
  if (entry.event === 'approval' || entry.event === 'execution') return 'cleared';
  if (entry.event === 'rejection') return 'refused';
  if (entry.event === 'target-changed') return 'held';
  return 'neutral';
}

/** The word on the entry's stamp, without the monitor-mode note. */
export function entryWord(entry: Core): string {
  if (entry.outcome !== null) return OUTCOME_WORDS[entry.outcome];
  if (entry.event !== 'decision') return EVENT_WORDS[entry.event] ?? entry.event;
  return entry.decision === null ? 'Decision' : entry.decision.charAt(0).toUpperCase() + entry.decision.slice(1);
}

export const entryTitle = (entry: Core): string => `${entryWord(entry)}${entry.event === 'decision' && !entry.enforced ? ' (not enforced)' : ''}`;

/** A ledger entry as a node on the chain rail. `extra` is appended to the meta line. */
export function railEntry(entry: RailEntry, now: number, extra?: ReactNode): ChainEntry {
  const target = entry.issue ?? entry.project;
  return {
    seq: entry.seq,
    hash: entry.hash,
    prevHash: entry.prevHash,
    refSeq: entry.refSeq,
    revert: entry.event === 'revert',
    verdict: entryVerdict(entry),
    filled: entry.enforced,
    title: (
      <>
        <strong>{entryTitle(entry)}</strong>
        {entry.tool !== null && <span>{toolName(entry.tool)}</span>}
        {target !== null && <span className="ck-mono">{target}</span>}
        {entry.sample && <SampleTag />}
      </>
    ),
    meta: (
      <>
        <span>{ago(entry.ts, now)}</span>
        {extra}
      </>
    ),
  };
}

const show = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

/** The whole record, as a ruled form. Everything is shown as text. */
export function EntryRecord({ entry, people }: { entry: EntryView; people: People }) {
  const detail = Object.entries(entry.detail);
  const row = (label: string, value: ReactNode): ReactNode => (
    <>
      <dt className="ck-label">{label}</dt>
      <dd>{value}</dd>
    </>
  );
  return (
    <dl className="ck-form">
      {row('When', when(entry.ts))}
      {row('Event', EVENT_WORDS[entry.event] ?? entry.event)}
      {entry.decision !== null && row('Verdict', `${entry.decision}${entry.enforced ? '' : ' (recorded only: monitor mode)'}`)}
      {entry.tool !== null && row('Tool', toolName(entry.tool))}
      {(entry.issue ?? entry.project) !== null && row('Target', <span className="ck-mono">{entry.issue ?? entry.project}</span>)}
      {row(entry.event === 'decision' || entry.event === 'execution' ? 'Acting for' : 'By', <Person id={entry.actor} people={people} />)}
      {entry.approver !== null && row('Approver', <Person id={entry.approver} people={people} />)}
      {entry.agentLabel !== null &&
        row(
          'Agent label',
          <>
            {entry.agentLabel} <span className="ck-muted">(self-reported, unverified)</span>
          </>,
        )}
      {entry.ruleId !== null && row('Rule', entry.rule ?? <span className="ck-muted">A rule that has since been deleted</span>)}
      {entry.requestId !== null && row('Request', <span className="ck-mono">{entry.requestId}</span>)}
      {entry.refSeq !== null && row('Refers to', <span className="ck-mono">#{entry.refSeq}</span>)}
      {detail.length > 0 &&
        row(
          'Detail',
          <ul className="ck-stack sm">
            {detail.map(([key, value]) => (
              <li key={key}>
                <span className="ck-mono ck-muted">{key}</span> <span className="ck-mono">{show(value)}</span>
              </li>
            ))}
          </ul>,
        )}
      {entry.payloadHash !== null && row('Payload hash', <span className="ck-mono">{entry.payloadHash}</span>)}
      {row('Hash', <span className="ck-mono">{entry.hash}</span>)}
      {row('Previous hash', <span className="ck-mono">{entry.prevHash}</span>)}
    </dl>
  );
}
