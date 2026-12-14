import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, ErrorState, Icon, NoPermission, Notice, Stamp, decisionVerdict } from '../../../ui-kit/src';
import type { Verdict } from '../../../ui-kit/src';
import { api } from '../api';
import type { Refusal, ToolResult } from '../api';
import { CallComposer, DryRunResult, callReady, cleanCall, emptyCall } from '../call';
import { Link } from '../router';

/**
 * The test bench. Compose one of the governed tool calls and either rehearse it (a dry run
 * writes and records nothing) or send it through the real pipeline as yourself. A live run is
 * exactly what an agent's call gets: the same permission check, detectors, rules and ledger.
 */

const DENIED = new Set(['NOT_ADMIN', 'NOT_APPROVER']);

function Refused({ result }: { result: Refusal }) {
  if (DENIED.has(result.code)) return <NoPermission>{result.reason}</NoPermission>;
  if (result.code === 'INVALID_INPUT') {
    return (
      <Notice tone="held" icon="alert">
        {result.reason}
      </Notice>
    );
  }
  return <ErrorState title="The run did not complete" reason={result.reason} />;
}

const STATUS: Record<ToolResult['status'], { verdict: Verdict; word: string }> = {
  executed: { verdict: 'cleared', word: 'Executed' },
  held: { verdict: 'held', word: 'Held' },
  refused: { verdict: 'refused', word: 'Refused' },
  failed: { verdict: 'refused', word: 'Failed' },
  error: { verdict: 'neutral', word: 'Error' },
};

function LiveResult({ result }: { result: ToolResult }) {
  const status = STATUS[result.status];
  // In monitor mode a held or refused call still executes; the stamp keeps the verdict's colour.
  const verdict = result.decision !== null && !result.enforced ? decisionVerdict(result.decision) : status.verdict;
  return (
    <div className="ck-stack">
      <div className="ck-row between top">
        <div className="ck-stack sm">
          <div className="ck-label">Live run: this went through the real pipeline</div>
          <p>
            <strong>{result.reason}</strong>
          </p>
          <p className="ck-muted ck-small">
            {result.decision === null
              ? 'The call never reached the rules.'
              : `The rules said ${result.decision}${result.rule === null ? ' (default effect)' : `, by \u{201C}${result.rule}\u{201D}`}.`}
            {!result.enforced && ' Monitor mode: the verdict was recorded but not applied.'}
          </p>
        </div>
        <Stamp verdict={verdict} enforced={result.enforced}>
          {status.word}
        </Stamp>
      </div>
      <dl className="ck-form">
        {result.requestId !== null && (
          <>
            <dt className="ck-label">Request</dt>
            <dd>
              <Link to={`/approvals/${result.requestId}`} className="ck-link">
                Open the held change
              </Link>{' '}
              <span className="ck-mono ck-muted">{result.requestId}</span>
            </dd>
          </>
        )}
        <dt className="ck-label">Ledger</dt>
        <dd>
          {result.ledger.length === 0 ? (
            <span className="ck-muted">No entry was written.</span>
          ) : (
            <>
              <span className="ck-mono">{result.ledger.map((seq) => `#${seq}`).join(', ')}</span>{' '}
              <Link to="/ledger" className="ck-link">
                Open the ledger
              </Link>
            </>
          )}
        </dd>
        {result.notified !== undefined && (
          <>
            <dt className="ck-label">Approvers</dt>
            <dd>{result.notified ? 'Notified by email.' : `Not notified (${result.notifyError ?? 'unknown reason'}).`}</dd>
          </>
        )}
        <dt className="ck-label">Told to the agent</dt>
        <dd>
          <blockquote className="ck-quote">{result.next}</blockquote>
        </dd>
      </dl>
    </div>
  );
}

export function Bench() {
  const client = useQueryClient();
  const [draft, setDraft] = useState(emptyCall());
  const [armed, setArmed] = useState(false);
  const [shown, setShown] = useState<'dry' | 'live' | null>(null);
  /** The call was edited after the result on screen was produced. */
  const [edited, setEdited] = useState(false);
  const dry = useMutation({ mutationFn: () => api.dryRun(cleanCall(draft)) });
  const live = useMutation({ mutationFn: () => api.liveRun(cleanCall(draft)), onSuccess: () => client.invalidateQueries() });
  const ready = callReady(draft);
  const busy = dry.isPending || live.isPending;

  const change = (next: typeof draft): void => {
    setDraft(next);
    setArmed(false);
    setEdited(true);
  };

  return (
    <div className="ck-stack lg">
      <header className="ck-stack sm">
        <h1 className="ck-title">Test bench</h1>
        <p className="ck-muted measure">
          Send a tool call through Clearance without an AI client. A dry run shows the signals and the rule that would decide, and writes nothing. A live run is the real
          thing, as you: if it is cleared, Jira is changed.
        </p>
      </header>

      <div className="ck-grid two">
        <section className="ck-sheet ck-stack" aria-labelledby="compose-title">
          <div className="ck-section-head">
            <h2 className="ck-heading" id="compose-title">
              The call
            </h2>
            <span className="ck-muted ck-small">As you</span>
          </div>
          <CallComposer value={draft} onChange={change} />
          <div className="ck-row">
            <Button
              variant="primary"
              disabled={!ready || busy}
              onClick={() => {
                setShown('dry');
                setEdited(false);
                dry.mutate();
              }}
            >
              <Icon name="eye" /> Dry run
            </Button>
            {armed ? (
              <>
                <Button
                  variant="danger"
                  disabled={!ready || busy}
                  onClick={() => {
                    setArmed(false);
                    setShown('live');
                    setEdited(false);
                    live.mutate();
                  }}
                >
                  <Icon name="play" /> Yes, run it for real
                </Button>
                {/* Focus lands on the safe answer; the button that opened this pair is gone. */}
                <Button variant="quiet" autoFocus onClick={() => setArmed(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button disabled={!ready || busy} onClick={() => setArmed(true)}>
                <Icon name="play" /> Run live
              </Button>
            )}
          </div>
          {armed && (
            <p className="ck-small ck-muted" role="status">
              A live run is recorded in the ledger and, if the rules clear it, changes Jira as you.
            </p>
          )}
        </section>

        <section className="ck-sheet ck-stack" aria-labelledby="result-title" aria-live="polite">
          <div className="ck-section-head">
            <h2 className="ck-heading" id="result-title">
              Result
            </h2>
          </div>
          {shown === null && <p className="ck-muted">Nothing has been run yet.</p>}
          {shown !== null && edited && !busy && <Notice icon="info">This result is for the call as it was before you changed it.</Notice>}
          {shown === 'dry' && dry.isPending && <p className="ck-muted">Rehearsing{'\u{2026}'}</p>}
          {shown === 'live' && live.isPending && <p className="ck-muted">Running{'\u{2026}'}</p>}
          {shown === 'dry' && dry.isError && <ErrorState title="The dry run did not complete" reason="The request did not reach Clearance. Nothing was written." onRetry={() => dry.mutate()} />}
          {shown === 'live' && live.isError && (
            <ErrorState title="The outcome is unknown" reason="The request did not come back, so the change may or may not have been made. Check the ledger before running it again." />
          )}
          {shown === 'dry' && dry.data !== undefined && !dry.isPending && (dry.data.ok ? <DryRunResult result={dry.data} /> : <Refused result={dry.data} />)}
          {shown === 'live' && live.data !== undefined && !live.isPending && (live.data.ok ? <LiveResult result={live.data.result} /> : <Refused result={live.data} />)}
        </section>
      </div>
    </div>
  );
}
