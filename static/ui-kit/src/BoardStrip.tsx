import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { plural } from './format';

/**
 * The review board's advice: three examiner columns over the Arbiter's bar. Every part is
 * labelled "Advisory", because none of it decides anything. Model text is shown as quoted,
 * inert text. When a rule lowered the model's recommendation, the bar says so.
 */

export type Seat<T> = { ok: true; result: T; dropped: number } | { ok: false; reason: string };

export interface Brief {
  status: 'complete' | 'partial' | 'unavailable';
  model: string;
  examiners: {
    context: Seat<{ fit: string; findings: Array<{ code: string; issueKeys: string[]; note: string }>; confidence: number }>;
    injection: Seat<{ verdict: string; spans: Array<{ source: string; quote: string; technique: string }>; confidence: number }>;
    impact: Seat<{ blastRadius: string; affectedIssueKeys: string[]; findings: Array<{ code: string; note: string }>; confidence: number }>;
  } | null;
  arbiter:
    | { ok: true; recommendation: string; modelRecommendation: string; clamped: boolean; summary: string; keyRisks: string[]; questionsForApprover: string[] }
    | { ok: false; reason: string };
  usage: { inputTokens: number; outputTokens: number; calls: number; estimated: boolean };
  cost: { inputCredits: number; outputCredits: number; usd: number } | null;
  ms: number;
}

export type BoardView = { state: 'off' | 'queued' | 'running' | 'unavailable' } | { state: 'ready'; brief: Brief };

const WHY: Record<string, string> = {
  timeout: 'it did not answer in time',
  error: 'the call failed',
  schema: 'its answer was not in the required form and was discarded',
  'over-budget': 'the token budget for this review did not allow it',
  'no-input': 'there was nothing for it to work from',
};
const why = (reason: string): string => WHY[reason] ?? reason;
const percent = (confidence: number): string => `${Math.round(confidence * 100)}%`;
const words = (code: string): string => code.replace(/[-_]/g, ' ');

const Advisory = () => <span className="ck-tag">Advisory</span>;

function Column<T>({ kind, name, seat, headline, children }: { kind: 'context' | 'injection' | 'impact'; name: string; seat: Seat<T>; headline: (result: T) => { label: string; value: string; confidence: number }; children: (result: T) => ReactNode }) {
  const top = seat.ok ? headline(seat.result) : null;
  return (
    <section className={`ck-board-col ${kind}`} aria-label={`${name} examiner, advisory`}>
      <div className="ck-board-name">
        <span>{name}</span>
        <Advisory />
      </div>
      {seat.ok && top !== null ? (
        <>
          <div className="ck-label" aria-hidden="true">
            {top.label}
          </div>
          <div className="ck-board-verdict">
            <span className="ck-sr">{top.label}: </span>
            {words(top.value)}
          </div>
          <div className="ck-small ck-muted">Confidence {percent(top.confidence)}</div>
          <ul className="ck-board-findings">{children(seat.result)}</ul>
          {seat.dropped > 0 && <p className="ck-small ck-muted">{plural(seat.dropped, 'claim')} removed: a quote that is not in the text, or an issue that is not in the evidence.</p>}
        </>
      ) : (
        <p className="ck-small ck-muted">Unavailable: {why(seat.ok ? '' : seat.reason)}.</p>
      )}
    </section>
  );
}

const RECOMMENDS: Record<string, { text: string; tone: string; icon: 'check' | 'refuse' | 'info' }> = {
  approve: { text: 'Suggests approving', tone: 'v-cleared', icon: 'check' },
  reject: { text: 'Suggests rejecting', tone: 'v-refused', icon: 'refuse' },
  needs_info: { text: 'Suggests asking for more', tone: 'v-held', icon: 'info' },
};

function Ready({ brief }: { brief: Brief }) {
  const { arbiter, examiners } = brief;
  const advice = arbiter.ok ? (RECOMMENDS[arbiter.recommendation] ?? { text: words(arbiter.recommendation), tone: 'v-neutral', icon: 'info' as const }) : null;
  return (
    <div className="ck-board">
      {examiners === null ? (
        <p className="ck-board-foot">The examiners were not asked.</p>
      ) : (
        <div className="ck-board-cols">
          <Column kind="context" name="Context" seat={examiners.context} headline={(result) => ({ label: 'Fit', value: result.fit, confidence: result.confidence })}>
            {(result) =>
              result.findings.map((finding, index) => (
                <li key={index}>
                  <span className="ck-label">{words(finding.code)}</span> {finding.issueKeys.length > 0 && <span className="ck-mono">{finding.issueKeys.join(', ')}</span>}
                  <div>{finding.note}</div>
                </li>
              ))
            }
          </Column>
          <Column kind="injection" name="Injection" seat={examiners.injection} headline={(result) => ({ label: 'Verdict', value: result.verdict, confidence: result.confidence })}>
            {(result) =>
              result.spans.map((span, index) => (
                <li key={index}>
                  <span className="ck-label">
                    {words(span.technique)}, in the {span.source === 'payload' ? 'text to be written' : 'issue'}
                  </span>
                  <blockquote className="ck-quote">{span.quote}</blockquote>
                </li>
              ))
            }
          </Column>
          <Column kind="impact" name="Impact" seat={examiners.impact} headline={(result) => ({ label: 'Blast radius', value: result.blastRadius, confidence: result.confidence })}>
            {(result) => (
              <>
                {result.affectedIssueKeys.length > 0 && (
                  <li>
                    <span className="ck-label">Affects</span> <span className="ck-mono">{result.affectedIssueKeys.join(', ')}</span>
                  </li>
                )}
                {result.findings.map((finding, index) => (
                  <li key={index}>
                    <span className="ck-label">{words(finding.code)}</span>
                    <div>{finding.note}</div>
                  </li>
                ))}
              </>
            )}
          </Column>
        </div>
      )}

      <section className="ck-board-bar" aria-label="Arbiter, advisory">
        <div className="ck-stack sm">
          <div className="ck-row">
            <span className="ck-heading">Arbiter</span>
            <Advisory />
          </div>
          {arbiter.ok && advice !== null && (
            <span className={`ck-tag verdict ${advice.tone}`}>
              <Icon name={advice.icon} /> {advice.text}
            </span>
          )}
          {arbiter.ok && arbiter.clamped && (
            <span className="ck-tag ink">
              <Icon name="shield" /> Downgraded by rule
            </span>
          )}
        </div>
        <div className="grow ck-stack sm">
          {arbiter.ok ? (
            <>
              {arbiter.clamped && (
                <p className="ck-small ck-muted">
                  The model said {'\u{201C}'}
                  {words(arbiter.modelRecommendation)}
                  {'\u{201D}'}. A rule lowered that: a detector fired or the injection check was not clean, and a model cannot recommend approval over a rule.
                </p>
              )}
              <p>{arbiter.summary}</p>
              {arbiter.keyRisks.length > 0 && (
                <div>
                  <div className="ck-label">Risks</div>
                  <ul className="ck-board-list">
                    {arbiter.keyRisks.map((risk, index) => (
                      <li key={index}>{risk}</li>
                    ))}
                  </ul>
                </div>
              )}
              {arbiter.questionsForApprover.length > 0 && (
                <div>
                  <div className="ck-label">Questions for you</div>
                  <ul className="ck-board-list">
                    {arbiter.questionsForApprover.map((question, index) => (
                      <li key={index}>{question}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <p className="ck-muted">No summary: {why(arbiter.reason)}.</p>
          )}
        </div>
      </section>

      <p className="ck-board-foot">
        <span className="ck-mono">{brief.model}</span>: {plural(brief.usage.calls, 'call')}, {brief.usage.inputTokens} tokens in, {brief.usage.outputTokens} out
        {brief.usage.estimated ? ' (partly estimated)' : ''}
        {brief.cost !== null && `, $${brief.cost.usd.toFixed(4)}`}.
      </p>
    </div>
  );
}

const WAITING: Record<'off' | 'queued' | 'running' | 'unavailable', string> = {
  off: 'The review board was not asked about this change.',
  queued: 'The review board is looking at this change\u{2026}',
  running: 'The review board is looking at this change\u{2026}',
  unavailable: 'No review arrived for this change. You can decide without one.',
};

export function BoardStrip({ board }: { board: BoardView }) {
  if (board.state === 'ready') return <Ready brief={board.brief} />;
  return (
    <div className="ck-board">
      <p className="ck-board-foot" role="status">
        {WAITING[board.state]}
      </p>
    </div>
  );
}
