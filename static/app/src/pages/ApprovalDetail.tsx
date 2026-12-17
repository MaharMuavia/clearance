import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { BoardStrip, Button, Diff, Icon, Notice, Stamp, statusStamp, toolName, when } from '../../../ui-kit/src';
import { api, SAMPLE_LABEL } from '../api';
import type { ApprovalDetail as Detail, Outcome, People } from '../api';
import { Link } from '../router';
import { Loaded, OutcomeNotice, Person, SampleTag, useNow } from '../shared';

/**
 * One held change as a manifest: what would be written, to what, who asked, why it was held,
 * and the stamp. Approve executes it at once as the requester; both decisions need a note.
 * Text from an issue or an agent is always shown as inert, quoted text.
 */

const NOTE_MAX = 500;

function countdown(ms: number): string {
  if (ms <= 0) return 'now';
  const seconds = Math.floor(ms / 1000);
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}

export function Expiry({ at }: { at: number }) {
  const now = useNow(1000);
  const left = at - now;
  return (
    <span className={left < 3_600_000 ? 'v-held urgent' : undefined}>
      <Icon name="clock" /> Expires in <span className="ck-num">{countdown(left)}</span>
      <span className="ck-muted"> ({when(at)})</span>
    </span>
  );
}

export function Decide({ request, onOutcome }: { request: Detail; onOutcome: (outcome: Outcome) => void }) {
  const client = useQueryClient();
  const id = useId();
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (kind: 'approve' | 'reject') => (kind === 'approve' ? api.approve(request.id, note, request.reviewHash) : api.reject(request.id, note)),
    onSuccess: async (outcome) => {
      onOutcome(outcome);
      await client.invalidateQueries();
    },
  });
  const empty = note.trim() === '';

  return (
    <section className="ck-sheet ck-stack decide" aria-labelledby={`${id}-title`}>
      <div className="ck-section-head">
        <h2 className="ck-heading" id={`${id}-title`}>
          Decide
        </h2>
        <Expiry at={request.expiresAt} />
      </div>
      <p className="ck-muted measure">
        Approving executes exactly the change shown above, at once, as the requester.{' '}
        {request.reversible ? 'It can be reverted afterwards.' : 'This kind of change cannot be reverted from Clearance.'}
      </p>
      {!request.canDecide && <Notice icon="info">You cannot approve this request: it is your own, or you are not an approver. An approver can still reject it. On a site with one approver, a Jira admin can switch the four-eyes rule off in Settings.</Notice>}
      <div className="ck-field">
        <label className="ck-label" htmlFor={id}>
          Note (required)
        </label>
        <textarea id={id} className="ck-textarea" value={note} maxLength={NOTE_MAX} required aria-required="true" onChange={(event) => setNote(event.target.value)} aria-describedby={`${id}-hint`} />
        <span className="ck-hint" id={`${id}-hint`}>
          Kept with the request and shown to the person who asked. {NOTE_MAX - note.length} characters left.
        </span>
      </div>
      <div className="ck-row">
        <Button variant="primary" disabled={decide.isPending || empty || !request.canDecide} onClick={() => decide.mutate('approve')}>
          <Icon name="check" /> Approve and execute
        </Button>
        <Button variant="danger" disabled={decide.isPending || empty} onClick={() => decide.mutate('reject')}>
          <Icon name="refuse" /> Reject
        </Button>
        {decide.isPending && (
          <span className="ck-muted" role="status">
            Working{'\u{2026}'}
          </span>
        )}
      </div>
      {decide.isError && (
        <Notice tone="refused" icon="alert">
          The decision did not reach Clearance, so it may not have been recorded. Reload this request before trying again.
        </Notice>
      )}
    </section>
  );
}

function Manifest({ request, people }: { request: Detail; people: People }) {
  const stamp = statusStamp(request.status);
  return (
    <section className="ck-sheet manifest" aria-label="Manifest">
      <div className="manifest-head">
        <div className="ck-stack sm">
          <div className="ck-label">Manifest</div>
          <h1 className="ck-heading lg">
            {toolName(request.tool)} on <span className="ck-mono manifest-target">{request.issueKey ?? request.projectKey}</span>
          </h1>
          <div className="ck-row">
            <span className="ck-mono ck-muted">{request.id}</span>
            {request.agentLabel === SAMPLE_LABEL && <SampleTag />}
          </div>
        </div>
        <Stamp verdict={stamp.verdict} size="lg">
          {stamp.word}
        </Stamp>
      </div>
      <dl className="ck-form">
        <dt className="ck-label">Asked for by</dt>
        <dd>
          <Person id={request.requester} people={people} />
          {request.agentLabel !== null && (
            <span className="ck-muted">
              {' '}
              via {'\u{201C}'}
              {request.agentLabel}
              {'\u{201D}'} (self-reported, unverified)
            </span>
          )}
        </dd>
        <dt className="ck-label">Held because</dt>
        <dd>
          {request.reason}
          {request.rule !== null && <span className="ck-muted"> Rule: {request.rule}.</span>}
        </dd>
        <dt className="ck-label">Asked</dt>
        <dd>{when(request.createdAt)}</dd>
        {request.status === 'pending' && (
          <>
            <dt className="ck-label">Deadline</dt>
            <dd>
              <Expiry at={request.expiresAt} />
            </dd>
          </>
        )}
        {request.status === 'expired' && (
          <>
            <dt className="ck-label">Expired</dt>
            <dd>{when(request.expiresAt)}. Nothing was executed.</dd>
          </>
        )}
        {request.decidedBy !== null && (
          <>
            <dt className="ck-label">Decided by</dt>
            <dd>
              <Person id={request.decidedBy} people={people} /> <span className="ck-muted">{when(request.decidedAt)}</span>
            </dd>
          </>
        )}
        {request.decisionNote !== null && (
          <>
            <dt className="ck-label">Note</dt>
            <dd>
              <blockquote className="ck-quote">{request.decisionNote}</blockquote>
            </dd>
          </>
        )}
        {request.failureReason !== null && (
          <>
            <dt className="ck-label">Failure</dt>
            <dd>{request.failureReason}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

function Request({ request, people }: { request: Detail; people: People }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  useEffect(() => setOutcome(null), [request.id]);
  const pending = request.status === 'pending';

  return (
    <div className="ck-stack lg">
      <Manifest request={request} people={people} />
      <OutcomeNotice outcome={outcome} />

      <section className="ck-stack" aria-labelledby="diff-title">
        <div className="ck-section-head">
          <h2 className="ck-heading" id="diff-title">
            The change
          </h2>
          <span className="ck-muted ck-small">{pending ? 'Exactly this will be written if you approve.' : 'What was asked for.'}</span>
        </div>
        {request.diff.length === 0 ? (
          <p className="ck-muted">This change cannot be shown as a comparison.</p>
        ) : (
          request.diff.map((field) => (
            <div key={field.field} className="ck-stack sm">
              <div className="ck-label">{field.field}</div>
              <Diff before={field.before} after={field.after} />
            </div>
          ))
        )}
      </section>

      <section className="ck-stack" aria-labelledby="signals-title">
        <div className="ck-section-head">
          <h2 className="ck-heading" id="signals-title">
            Signals
          </h2>
          <span className="ck-muted ck-small">What the detectors found, with the text that matched.</span>
        </div>
        {request.hits.length === 0 ? (
          <p className="ck-muted">No detector fired. A rule held this change for another reason.</p>
        ) : (
          <ul className="ck-sheet flush ck-signals">
            {request.hits.map((hit, index) => (
              <li key={index} className={`ck-stack sm ${hit.signal.startsWith('payload.') ? 'v-refused' : 'v-held'}`}>
                <div className="ck-row">
                  <span className="ck-tag verdict">
                    <Icon name="alert" /> {hit.signal}
                  </span>
                  <span className="ck-small ck-muted">
                    {hit.technique}
                    {hit.source !== null && <>, in {hit.source}</>}
                  </span>
                </div>
                <blockquote className="ck-quote">{hit.excerpt}</blockquote>
              </li>
            ))}
          </ul>
        )}
      </section>

      {request.board !== null && (
        <section className="ck-stack" aria-labelledby="board-title">
          <div className="ck-section-head">
            <h2 className="ck-heading" id="board-title">
              Review board
            </h2>
            <span className="ck-muted ck-small">Advice from AI models that have no tools. It cannot approve, reject or change anything. You decide.</span>
          </div>
          <BoardStrip board={request.board} />
        </section>
      )}

      {pending && <Decide request={request} onOutcome={setOutcome} />}
    </div>
  );
}

export function ApprovalDetail({ id, backTo }: { id: string; backTo: { path: string; label: string } }) {
  const detail = useQuery({
    queryKey: ['approval', id],
    queryFn: () => api.getApproval(id),
    // While a review is on its way, look again every few seconds.
    refetchInterval: (query) => {
      const data = query.state.data;
      return data?.ok === true && (data.request.board?.state === 'queued' || data.request.board?.state === 'running') ? 5000 : false;
    },
  });
  return (
    <div className="ck-stack">
      <div>
        <Link to={backTo.path} className="ck-link">
          <Icon name="back" /> {backTo.label}
        </Link>
      </div>
      <Loaded query={detail} loading="Loading the request">
        {(data) => <Request request={data.request} people={data.people} />}
      </Loaded>
    </div>
  );
}
