import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { ApprovalDetail, ApprovalItem, BoardView, Brief, ChangeItem, Filter, Json, Me, Outcome, Seat } from './api';

/**
 * The working Approvals screen: the queue, one request in full, approve or reject with a
 * note, and recent agent changes with Revert. Plain on purpose; the design system arrives
 * with the full app. Every value from Jira or an agent is rendered as inert text.
 */

const when = (ts: number | null): string => (ts === null ? '' : new Date(ts).toLocaleString());
const show = (value: Json | undefined): string => (typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2));

function Banner({ outcome }: { outcome: Outcome | null }) {
  if (outcome === null) return null;
  return (
    <div className={`banner ${outcome.ok ? 'ok' : 'bad'}`} role="status">
      <strong>{outcome.code}</strong> {outcome.reason}
      {outcome.code === 'REVERT_CONFLICT' && (
        <dl>
          <dt>The agent wrote</dt>
          <dd>
            <pre>{show(outcome.expected)}</pre>
          </dd>
          <dt>The issue holds now</dt>
          <dd>
            <pre>{show(outcome.current)}</pre>
          </dd>
        </dl>
      )}
    </div>
  );
}

function Values({ title, values }: { title: string; values: { [key: string]: Json } }) {
  const keys = Object.keys(values);
  return (
    <>
      <h3>{title}</h3>
      {keys.length === 0 ? (
        <p className="muted">Nothing.</p>
      ) : (
        <dl>
          {keys.map((key) => (
            <div key={key} className="pair">
              <dt>{key}</dt>
              <dd>
                <pre>{show(values[key])}</pre>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

const WHY: Record<string, string> = {
  timeout: 'it did not answer in time',
  error: 'the call failed',
  schema: 'its answer was not in the required form and was discarded',
  'over-budget': 'the token budget for this review did not allow it',
  'no-input': 'there was nothing for it to work from',
};
const why = (reason: string): string => WHY[reason] ?? reason;
const percent = (confidence: number): string => `${Math.round(confidence * 100)}%`;

function SeatBlock<T>({ name, seat, children }: { name: string; seat: Seat<T>; children: (result: T) => React.ReactNode }) {
  return (
    <div className="seat">
      <h4>{name}</h4>
      {seat.ok ? (
        <>
          {children(seat.result)}
          {seat.dropped > 0 && (
            <p className="muted">
              {seat.dropped} claim{seat.dropped === 1 ? '' : 's'} removed: a quote that is not in the text, or an issue that is not in the evidence.
            </p>
          )}
        </>
      ) : (
        <p className="muted">Unavailable: {why(seat.reason)}.</p>
      )}
    </div>
  );
}

function BriefBlock({ brief }: { brief: Brief }) {
  const { arbiter, examiners } = brief;
  return (
    <>
      {arbiter.ok ? (
        <div className="seat">
          <h4>
            Recommendation: <span className={`rec ${arbiter.recommendation}`}>{arbiter.recommendation.replace('_', ' ')}</span>
          </h4>
          {arbiter.clamped && (
            <p className="muted">
              The model said “{arbiter.modelRecommendation}”. A rule lowered that: a detector fired or the injection check was not clean, and a model
              cannot recommend approval over a rule.
            </p>
          )}
          <p>{arbiter.summary}</p>
          {arbiter.keyRisks.length > 0 && (
            <>
              <p className="muted">Risks</p>
              <ul>
                {arbiter.keyRisks.map((risk, index) => (
                  <li key={index}>{risk}</li>
                ))}
              </ul>
            </>
          )}
          {arbiter.questionsForApprover.length > 0 && (
            <>
              <p className="muted">Questions for you</p>
              <ul>
                {arbiter.questionsForApprover.map((question, index) => (
                  <li key={index}>{question}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : (
        <p className="muted">No summary: {why(arbiter.reason)}.</p>
      )}

      {examiners === null ? (
        <p className="muted">The examiners were not asked.</p>
      ) : (
        <>
          <SeatBlock name="Injection examiner" seat={examiners.injection}>
            {(result) => (
              <>
                <p>
                  Verdict: <strong>{result.verdict}</strong> <span className="muted">(confidence {percent(result.confidence)})</span>
                </p>
                {result.spans.map((span, index) => (
                  <div key={index}>
                    <span className="muted">
                      {span.technique}, in the {span.source === 'payload' ? 'text to be written' : 'issue'}:
                    </span>
                    <pre>{span.quote}</pre>
                  </div>
                ))}
              </>
            )}
          </SeatBlock>
          <SeatBlock name="Context examiner" seat={examiners.context}>
            {(result) => (
              <>
                <p>
                  Fit: <strong>{result.fit}</strong> <span className="muted">(confidence {percent(result.confidence)})</span>
                </p>
                <ul>
                  {result.findings.map((finding, index) => (
                    <li key={index}>
                      <code>{finding.code}</code> {finding.issueKeys.join(', ')} {finding.note}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </SeatBlock>
          <SeatBlock name="Impact examiner" seat={examiners.impact}>
            {(result) => (
              <>
                <p>
                  Blast radius: <strong>{result.blastRadius}</strong> <span className="muted">(confidence {percent(result.confidence)})</span>
                  {result.affectedIssueKeys.length > 0 && <> Affects {result.affectedIssueKeys.join(', ')}.</>}
                </p>
                <ul>
                  {result.findings.map((finding, index) => (
                    <li key={index}>
                      <code>{finding.code}</code> {finding.note}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </SeatBlock>
        </>
      )}
      <p className="muted">
        {brief.model}: {brief.usage.calls} call{brief.usage.calls === 1 ? '' : 's'}, {brief.usage.inputTokens} tokens in, {brief.usage.outputTokens} out
        {brief.usage.estimated ? ' (partly estimated)' : ''}
        {brief.cost !== null && `, ${brief.cost.usd.toFixed(4)}`}.
      </p>
    </>
  );
}

function Board({ board }: { board: BoardView }) {
  return (
    <>
      <h3>Review board (advisory)</h3>
      <p className="muted">Advice from AI models that have no tools. It cannot approve, reject or change anything. You decide.</p>
      {board.state === 'off' && <p className="muted">The review board was not asked about this change.</p>}
      {(board.state === 'queued' || board.state === 'running') && <p className="muted">The review board is looking at this change…</p>}
      {board.state === 'unavailable' && <p className="muted">No review arrived for this change. You can decide without one.</p>}
      {board.state === 'ready' && <BriefBlock brief={board.brief} />}
    </>
  );
}

function Detail({ id, onDecided }: { id: string; onDecided: () => void }) {
  const [request, setRequest] = useState<ApprovalDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const load = useCallback(async () => {
    const result = await api.getApproval(id);
    if (result.ok) {
      setRequest(result.request);
      setError(null);
    } else {
      setRequest(null);
      setError(result.reason);
    }
  }, [id]);

  useEffect(() => {
    setOutcome(null);
    setNote('');
    void load();
  }, [load]);

  // While a review is on its way, look again every few seconds.
  const waiting = request !== null && (request.board.state === 'queued' || request.board.state === 'running');
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => void load(), 5000);
    return () => clearTimeout(timer);
  }, [waiting, request, load]);

  const decide = async (kind: 'approve' | 'reject') => {
    setBusy(true);
    try {
      const result = kind === 'approve' ? await api.approve(id, note) : await api.reject(id, note);
      setOutcome(result);
      await load();
      onDecided();
    } finally {
      setBusy(false);
    }
  };

  if (error !== null) return <p className="banner bad">{error}</p>;
  if (request === null) return <p className="muted">Loading the request…</p>;
  const pending = request.status === 'pending';

  return (
    <section className="panel" aria-label="Request">
      <h2>
        {request.tool} on {request.issueKey ?? request.projectKey}
      </h2>
      <dl>
        <dt>Request</dt>
        <dd>
          <code>{request.id}</code>
        </dd>
        <dt>Status</dt>
        <dd>{request.status}</dd>
        <dt>Asked for by</dt>
        <dd>
          <code>{request.requester}</code>
          {request.agentLabel !== null && <span className="muted"> via “{request.agentLabel}” (self-reported, unverified)</span>}
        </dd>
        <dt>Held because</dt>
        <dd>
          {request.reason}
          {request.rule !== null && <span className="muted"> (rule: {request.rule})</span>}
        </dd>
        <dt>Asked</dt>
        <dd>{when(request.createdAt)}</dd>
        <dt>Expires</dt>
        <dd>{when(request.expiresAt)}</dd>
        {request.decidedBy !== null && (
          <>
            <dt>Decided by</dt>
            <dd>
              <code>{request.decidedBy}</code> {when(request.decidedAt)}
            </dd>
          </>
        )}
        {request.decisionNote !== null && (
          <>
            <dt>Note</dt>
            <dd>{request.decisionNote}</dd>
          </>
        )}
        {request.failureReason !== null && (
          <>
            <dt>Failure</dt>
            <dd>{request.failureReason}</dd>
          </>
        )}
      </dl>

      <Values title="What will be written (exactly this)" values={request.inputs} />
      <Values title="What the issue holds now, as last reviewed" values={request.before} />

      <h3>Signals</h3>
      {request.hits.length === 0 ? (
        <p className="muted">No detector fired.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Signal</th>
              <th>Where</th>
              <th>Matched text</th>
            </tr>
          </thead>
          <tbody>
            {request.hits.map((hit, index) => (
              <tr key={index}>
                <td>{hit.signal}</td>
                <td>{hit.source ?? ''}</td>
                <td>
                  <code>{hit.excerpt}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Board board={request.board} />

      <Banner outcome={outcome} />

      {pending && (
        <>
          <h3>Decide</h3>
          <p className="muted">
            Approving executes the change at once, as the requester.{' '}
            {request.reversible ? 'It can be reverted afterwards.' : 'This kind of change cannot be reverted from Clearance.'}
          </p>
          {!request.canDecide && <p className="muted">You cannot approve this request (your own request, or not an approver).</p>}
          <label htmlFor="note">Note (required)</label>
          <div>
            <textarea id="note" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
          </div>
          <div className="row">
            <button type="button" disabled={busy || note.trim() === '' || !request.canDecide} onClick={() => void decide('approve')}>
              Approve and execute
            </button>
            <button type="button" disabled={busy || note.trim() === ''} onClick={() => void decide('reject')}>
              Reject
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function Approvals() {
  const [filter, setFilter] = useState<Filter>('pending');
  const [items, setItems] = useState<ApprovalItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await api.listApprovals(filter);
    if (result.ok) {
      setItems(result.items);
      setError(null);
    } else {
      setItems([]);
      setError(result.reason);
    }
  }, [filter]);

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  return (
    <>
      <div className="row" role="group" aria-label="Filter">
        {(['pending', 'decided', 'expired'] as const).map((name) => (
          <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>
            {name}
          </button>
        ))}
        <button type="button" onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {error !== null && <p className="banner bad">{error}</p>}
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">Nothing here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Change</th>
              <th>Status</th>
              <th>Requester</th>
              <th>Held because</th>
              <th>Asked</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.tool} on {item.issueKey ?? item.projectKey}
                  {item.signals.length > 0 && <div className="muted">{item.signals.join(', ')}</div>}
                </td>
                <td>{item.status}</td>
                <td>
                  <code>{item.requester}</code>
                </td>
                <td>{item.reason}</td>
                <td>{when(item.createdAt)}</td>
                <td>
                  <button type="button" aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {selected !== null && <Detail id={selected} onDecided={() => void load()} />}
    </>
  );
}

function Changes() {
  const [items, setItems] = useState<ChangeItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const load = useCallback(async () => {
    const result = await api.listChanges();
    if (result.ok) {
      setItems(result.items);
      setError(null);
    } else {
      setItems([]);
      setError(result.reason);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revert = async (seq: number) => {
    setBusy(seq);
    try {
      setOutcome(await api.revert(seq));
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="row">
        <button type="button" onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {error !== null && <p className="banner bad">{error}</p>}
      <Banner outcome={outcome} />
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">No agent changes with a stored snapshot.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Ledger entry</th>
              <th>Change</th>
              <th>When</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.seq}>
                <td>#{item.seq}</td>
                <td>
                  {item.tool} on {item.issueKey}
                  {item.requestId !== null && <span className="muted"> (approved hold)</span>}
                </td>
                <td>{when(item.createdAt)}</td>
                <td>
                  {item.reverted ? (
                    <span className="muted">Reverted</span>
                  ) : item.reversible ? (
                    <button type="button" disabled={busy !== null} onClick={() => void revert(item.seq)}>
                      Revert
                    </button>
                  ) : (
                    <span className="muted">Cannot be reverted</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'approvals' | 'changes'>('approvals');

  useEffect(() => {
    void api.whoAmI().then(
      (result) => (result.ok ? setMe(result) : setError(result.reason)),
      () => setError('Clearance could not be reached.'),
    );
  }, []);

  if (error !== null) return <p className="banner bad">{error}</p>;
  if (me === null) return <p className="muted">Loading…</p>;

  return (
    <main>
      <h1>Clearance</h1>
      <p className="muted">
        Agents advise; rules and humans decide. Mode: {me.mode}. Four-eyes: {me.fourEyes ? 'on' : 'off'}. You are{' '}
        {me.isAdmin ? 'a Jira admin' : me.isApprover ? 'an approver' : 'not an approver'}.
      </p>
      {!me.isApprover ? (
        <p className="banner bad">Only Jira admins and members of the approvers group can review held changes.</p>
      ) : (
        <>
          <div className="row" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'approvals'} aria-pressed={tab === 'approvals'} onClick={() => setTab('approvals')}>
              Approvals
            </button>
            <button type="button" role="tab" aria-selected={tab === 'changes'} aria-pressed={tab === 'changes'} onClick={() => setTab('changes')}>
              Agent changes
            </button>
          </div>
          {tab === 'approvals' ? <Approvals /> : <Changes />}
        </>
      )}
    </main>
  );
}
