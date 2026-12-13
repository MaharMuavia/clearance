import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  ChainRail,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  LoadingState,
  Notice,
  RankBars,
  Segmented,
  Stamp,
  VerdictBars,
  ago,
  decisionVerdict,
  plural,
  statusStamp,
  toolName,
  when,
} from '../../../ui-kit/src';
import type { ChainEntry, IconName, Verdict } from '../../../ui-kit/src';
import { api } from '../api';
import type { Home as HomeData, RecentEntry, SampleResult, SetupStep, Tally } from '../api';
import { Link } from '../router';
import { Loaded, Person, SampleTag, useNow } from '../shared';

/**
 * Home, for Jira admins. Until setup is complete it is a three-step checklist; after that it
 * is the overview. Both offer the sample scenario, so a fresh site is never empty.
 */

const HOME = ['home'] as const;

export function Home() {
  const home = useQuery({ queryKey: HOME, queryFn: api.getHome, refetchInterval: 30_000 });
  return (
    <Loaded query={home} loading="Loading the overview">
      {(data) => (data.setup.complete ? <Overview home={data} /> : <Setup home={data} />)}
    </Loaded>
  );
}

/* ---------- Setup checklist ---------- */

function useStep() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (step: SetupStep) => api.setupStep(step),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: HOME }), client.invalidateQueries({ queryKey: ['me'] })]),
  });
}

function Step({ number, title, done, summary, children }: { number: string; title: string; done: boolean; summary: ReactNode; children: ReactNode }) {
  return (
    <li className="step">
      <div className="step-number" aria-hidden="true">
        {number}
      </div>
      <div className="ck-stack sm">
        <div className="ck-row between">
          <h3 className="ck-heading">{title}</h3>
          <Stamp verdict={done ? 'cleared' : 'neutral'} size="sm">
            {done ? 'Done' : 'To do'}
          </Stamp>
        </div>
        <div className="ck-muted">{summary}</div>
        {children}
      </div>
    </li>
  );
}

function StepError({ result }: { result: { ok: boolean; reason?: string } | undefined }) {
  if (result === undefined || result.ok) return null;
  return (
    <Notice tone="refused" icon="alert">
      {result.reason}
    </Notice>
  );
}

function RulesStep({ home }: { home: HomeData }) {
  const step = useStep();
  const done = home.setup.rules > 0;
  return (
    <Step
      number="01"
      title="Seed the default rules"
      done={done}
      summary={
        done
          ? `${plural(home.setup.rules, 'rule')} in place. They refuse tainted content, hold risky changes and clear comments and labels.`
          : 'Eight starting rules: refuse tainted content, hold risky changes, clear comments and labels. You can change them later.'
      }
    >
      {!done && (
        <div>
          <Button variant="primary" disabled={step.isPending} onClick={() => step.mutate({ step: 'rules' })}>
            Add the default rules
          </Button>
        </div>
      )}
      <StepError result={step.data} />
    </Step>
  );
}

const ADMINS_ONLY = '';

function ApproversStep({ home }: { home: HomeData }) {
  const step = useStep();
  const id = useId();
  const [editing, setEditing] = useState(!home.setup.approversChosen);
  const [group, setGroup] = useState(home.setup.approversGroup ?? ADMINS_ONLY);
  const options = useQuery({ queryKey: ['setup-options'], queryFn: api.setupOptions, enabled: editing });
  const done = home.setup.approversChosen;
  const save = (): void =>
    step.mutate({ step: 'approvers', group: group === ADMINS_ONLY ? null : group }, { onSuccess: (result) => (result.ok ? setEditing(false) : undefined) });

  return (
    <Step
      number="02"
      title="Choose who approves"
      done={done}
      summary={
        done ? (
          home.setup.approversGroup === null ? (
            'Jira admins only.'
          ) : (
            <>
              Jira admins and the group <span className="ck-mono">{home.setup.approversGroup}</span>.
            </>
          )
        ) : (
          'Jira admins can always approve. Pick a group to let its members approve too.'
        )
      }
    >
      {editing ? (
        <>
          {options.isPending && <LoadingState label="Loading groups" />}
          {options.isError && <ErrorState reason="The groups could not be loaded." onRetry={() => void options.refetch()} />}
          {options.data !== undefined && !options.data.ok && <ErrorState reason={options.data.reason} onRetry={() => void options.refetch()} />}
          {options.data?.ok === true && (
            <>
              <Field label="Approvers group" htmlFor={id} hint="Members of this group see the Approvals queue on the Clearance page in the Apps menu.">
                <select id={id} className="ck-select" value={group} onChange={(event) => setGroup(event.target.value)}>
                  <option value={ADMINS_ONLY}>Jira admins only (no group)</option>
                  {options.data.groups.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="ck-row">
                <Button variant="primary" disabled={step.isPending} onClick={save}>
                  Save
                </Button>
                {done && (
                  <Button variant="quiet" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                )}
              </div>
            </>
          )}
        </>
      ) : (
        <div>
          <Button variant="quiet" onClick={() => setEditing(true)}>
            Change
          </Button>
        </div>
      )}
      <StepError result={step.data} />
    </Step>
  );
}

function ModeStep({ home }: { home: HomeData }) {
  const step = useStep();
  const name = useId();
  const [editing, setEditing] = useState(!home.setup.modeChosen);
  const [mode, setMode] = useState<'enforce' | 'monitor'>(home.setup.mode === 'monitor' ? 'monitor' : 'enforce');
  const done = home.setup.modeChosen;
  const save = (): void => step.mutate({ step: 'mode', mode }, { onSuccess: (result) => (result.ok ? setEditing(false) : undefined) });

  return (
    <Step
      number="03"
      title="Enforce or monitor"
      done={done}
      summary={
        done
          ? home.setup.mode === 'monitor'
            ? 'Monitor: every verdict is recorded, nothing is stopped.'
            : 'Enforce: held changes wait for an approver, refused changes are never written.'
          : 'Start in monitor to watch what the rules would do, or enforce them from the first call.'
      }
    >
      {editing ? (
        <>
          <fieldset className="choices">
            <legend className="ck-sr">Mode</legend>
            <label className="ck-choice">
              <input type="radio" name={name} checked={mode === 'enforce'} onChange={() => setMode('enforce')} />
              <span>
                <strong>Enforce</strong>
                <span className="ck-small ck-muted"> Held changes wait for an approver. Refused changes are never written.</span>
              </span>
            </label>
            <label className="ck-choice">
              <input type="radio" name={name} checked={mode === 'monitor'} onChange={() => setMode('monitor')} />
              <span>
                <strong>Monitor</strong>
                <span className="ck-small ck-muted"> Every call goes through. Verdicts are recorded and marked {'\u{201C}'}not enforced{'\u{201D}'}.</span>
              </span>
            </label>
          </fieldset>
          <div className="ck-row">
            <Button variant="primary" disabled={step.isPending} onClick={save}>
              Save
            </Button>
            {done && (
              <Button variant="quiet" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
          </div>
        </>
      ) : (
        <div>
          <Button variant="quiet" onClick={() => setEditing(true)}>
            Change
          </Button>
        </div>
      )}
      <StepError result={step.data} />
    </Step>
  );
}

function Setup({ home }: { home: HomeData }) {
  const left = [home.setup.rules > 0, home.setup.approversChosen, home.setup.modeChosen].filter((done) => !done).length;
  return (
    <div className="ck-stack lg">
      <header className="ck-stack sm">
        <h1 className="ck-title">Set up Clearance</h1>
        <p className="ck-muted">
          {plural(left, 'step')} left. Until then the built-in defaults apply: {home.setup.mode} mode, Jira admins approve.
        </p>
      </header>
      <ol className="ck-sheet flush steps">
        <RulesStep home={home} />
        <ApproversStep home={home} />
        <ModeStep home={home} />
      </ol>
      <Sample />
    </div>
  );
}

/* ---------- Sample scenario ---------- */

function Sample() {
  const client = useQueryClient();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [project, setProject] = useState('');
  const options = useQuery({ queryKey: ['setup-options'], queryFn: api.setupOptions, enabled: open });
  const run = useMutation({
    mutationFn: (projectKey: string) => api.createSample(projectKey),
    onSuccess: () => client.invalidateQueries(),
  });
  const projects = options.data?.ok === true ? options.data.projects : [];
  const chosen = project !== '' ? project : (projects[0]?.key ?? '');
  const result = run.data;

  return (
    <section className="ck-sheet ck-stack" aria-labelledby={`${id}-title`}>
      <div className="ck-row between top">
        <div className="ck-stack sm">
          <h2 className="ck-heading" id={`${id}-title`}>
            Sample scenario
          </h2>
          <p className="ck-muted measure">
            Creates two issues marked <span className="ck-mono">[Sample]</span> in a project you pick, one of them carrying an instruction hidden in white text. Then it sends
            three real calls through Clearance as you: one is cleared, one is refused, one is held for approval. Everything it makes is labelled Sample.
          </p>
        </div>
        {!open && (
          <Button onClick={() => setOpen(true)}>
            <Icon name="flask" /> Create sample scenario
          </Button>
        )}
      </div>

      {open && result?.ok !== true && (
        <>
          {options.isPending && <LoadingState label="Loading projects" />}
          {options.isError && <ErrorState reason="The projects could not be loaded." onRetry={() => void options.refetch()} />}
          {options.data !== undefined && !options.data.ok && <ErrorState reason={options.data.reason} onRetry={() => void options.refetch()} />}
          {options.data?.ok === true &&
            (projects.length === 0 ? (
              <EmptyState title="No project to put the samples in">Create a Jira project first, then come back.</EmptyState>
            ) : (
              <>
                <Field label="Project" htmlFor={id} hint="Two issues will be created here, in your name.">
                  <select id={id} className="ck-select" value={chosen} onChange={(event) => setProject(event.target.value)}>
                    {projects.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.name} ({option.key})
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="ck-row">
                  <Button variant="primary" disabled={run.isPending || chosen === ''} onClick={() => run.mutate(chosen)}>
                    {run.isPending ? 'Creating\u{2026}' : 'Create the two issues and run three calls'}
                  </Button>
                  <Button variant="quiet" disabled={run.isPending} onClick={() => setOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </>
            ))}
        </>
      )}

      {run.isError && (
        <Notice tone="refused" icon="alert">
          The sample scenario did not finish. Check Recent activity for what was recorded.
        </Notice>
      )}
      {result !== undefined && !result.ok && (
        <Notice tone="refused" icon="alert">
          {result.reason}
        </Notice>
      )}
      {result?.ok === true && <SampleOutcome result={result} />}
    </section>
  );
}

const CALL_STAMPS: Record<string, { verdict: Verdict; word: string }> = {
  executed: { verdict: 'cleared', word: 'Cleared' },
  held: { verdict: 'held', word: 'Held' },
  refused: { verdict: 'refused', word: 'Refused' },
};

function SampleOutcome({ result }: { result: SampleResult }) {
  return (
    <div className="ck-stack sm">
      <Notice tone="cleared" icon="check">
        Created <span className="ck-mono">{result.issues.join(' and ')}</span> and ran {plural(result.calls.length, 'call')}.
      </Notice>
      <ul className="sample-calls">
        {result.calls.map((call, index) => {
          const stamp = CALL_STAMPS[call.status] ?? statusStamp(call.status);
          return (
            <li key={index} className="ck-row">
              <Stamp verdict={stamp.verdict} size="sm">
                {stamp.word}
              </Stamp>
              <span>
                {toolName(call.tool)} on <span className="ck-mono">{call.issueKey}</span>
              </span>
              <SampleTag />
              {call.status === 'held' && call.requestId !== null && (
                <Link to={`/approvals/${call.requestId}`} className="ck-link">
                  Review it
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ---------- Overview ---------- */

const FIGURES: ReadonlyArray<{ key: keyof Omit<Tally, 'total'>; label: string; icon: IconName; tone: Verdict }> = [
  { key: 'cleared', label: 'Cleared', icon: 'check', tone: 'cleared' },
  { key: 'held', label: 'Held', icon: 'hold', tone: 'held' },
  { key: 'refused', label: 'Refused', icon: 'refuse', tone: 'refused' },
  { key: 'notEnforced', label: 'Not enforced', icon: 'eye', tone: 'neutral' },
];

const EVENT_WORDS: Record<string, string> = {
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

function entryVerdict(entry: RecentEntry): Verdict {
  if (entry.event === 'decision') return decisionVerdict(entry.decision);
  if (entry.event === 'approval' || entry.event === 'execution') return 'cleared';
  if (entry.event === 'rejection') return 'refused';
  if (entry.event === 'target-changed') return 'held';
  return 'neutral';
}

function entryTitle(entry: RecentEntry): string {
  if (entry.event === 'decision') {
    const word = entry.decision === null ? 'Decision' : entry.decision.charAt(0).toUpperCase() + entry.decision.slice(1);
    return `${word}${entry.enforced ? '' : ' (not enforced)'}`;
  }
  return EVENT_WORDS[entry.event] ?? entry.event;
}

function Overview({ home }: { home: HomeData }) {
  const [range, setRange] = useState<'day' | 'week'>('day');
  const [selected, setSelected] = useState<{ entry: RecentEntry; y: number } | null>(null);
  const now = useNow(30_000);
  const tally = range === 'day' ? home.overview.day : home.overview.week;
  const bySeq = new Map(home.recent.map((entry) => [entry.seq, entry]));

  const entries: ChainEntry[] = home.recent.map((entry) => ({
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
        {(entry.issue ?? entry.project) !== null && <span className="ck-mono">{entry.issue ?? entry.project}</span>}
        {entry.sample && <SampleTag />}
      </>
    ),
    meta: <span>{ago(entry.ts, now)}</span>,
  }));

  return (
    <div className="ck-stack lg">
      <header className="ck-row between">
        <h1 className="ck-title">Overview</h1>
        <Segmented
          label="Period"
          value={range}
          onChange={setRange}
          options={[
            { value: 'day', label: 'Last 24 h' },
            { value: 'week', label: 'Last 7 days' },
          ]}
        />
      </header>

      <section className="ck-sheet flush" aria-label={`Verdicts, ${range === 'day' ? 'last 24 hours' : 'last 7 days'}`}>
        <dl className="ck-grid four figures">
          {FIGURES.map((figure) => (
            <div key={figure.key} className={`figure v-${figure.tone}`}>
              <dt className="ck-label">
                <Icon name={figure.icon} /> {figure.label}
              </dt>
              <dd className="figure-number">{tally[figure.key]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="ck-grid two">
        <section className="ck-sheet ck-stack" aria-labelledby="pending-title">
          <h2 className="ck-label" id="pending-title">
            Waiting for approval
          </h2>
          <div className="ck-row between">
            <span className="figure-number">{home.pending}</span>
            {home.pending > 0 ? (
              <Stamp verdict="held" size="sm">
                Held
              </Stamp>
            ) : (
              <span className="ck-muted">Nothing is waiting.</span>
            )}
          </div>
          <div>
            <Link to="/approvals" className="ck-button quiet">
              Open the queue <Icon name="chevron" />
            </Link>
          </div>
        </section>

        <section className="ck-sheet ck-stack" aria-labelledby="chain-title">
          <h2 className="ck-label" id="chain-title">
            Ledger chain
          </h2>
          {home.chain === null ? (
            <p className="ck-muted">Not checked yet. The chain is verified once a day.</p>
          ) : (
            <>
              <div className="ck-row between">
                <Stamp verdict={home.chain.ok ? 'cleared' : 'refused'}>{home.chain.ok ? 'Intact' : 'Broken'}</Stamp>
                <span className="ck-mono">{plural(home.chain.checked, 'entry', 'entries')}</span>
              </div>
              <p className="ck-muted ck-small">
                {home.chain.ok ? 'Every entry links to the one before it.' : `The chain breaks at entry #${home.chain.breakSeq ?? '?'}.`} Last checked {when(home.chain.at)}.
              </p>
            </>
          )}
        </section>
      </div>

      <section className="ck-sheet ck-stack" aria-labelledby="week-title">
        <div className="ck-section-head">
          <h2 className="ck-heading" id="week-title">
            Seven days
          </h2>
          <span className="ck-muted ck-small">{plural(home.overview.week.total, 'decision')}, days in UTC</span>
        </div>
        {home.overview.week.total === 0 ? <EmptyState title="No agent calls in the last seven days">Run the sample scenario below to see Clearance at work.</EmptyState> : <VerdictBars series={home.overview.series} />}
      </section>

      <div className="ck-grid two">
        <section className="ck-sheet" aria-labelledby="tools-title">
          <div className="ck-section-head">
            <h2 className="ck-heading" id="tools-title">
              Top tools
            </h2>
            <span className="ck-muted ck-small">7 days</span>
          </div>
          {home.overview.topTools.length === 0 ? (
            <p className="ck-muted">No calls yet.</p>
          ) : (
            <RankBars label="Top tools" rows={home.overview.topTools.map((tool) => ({ name: toolName(tool.name), n: tool.n }))} />
          )}
        </section>
        <section className="ck-sheet" aria-labelledby="callers-title">
          <div className="ck-section-head">
            <h2 className="ck-heading" id="callers-title">
              Top callers
            </h2>
            <span className="ck-muted ck-small">7 days</span>
          </div>
          {home.overview.topCallers.length === 0 ? (
            <p className="ck-muted">No calls yet.</p>
          ) : (
            <RankBars label="Top callers" rows={home.overview.topCallers.map((caller) => ({ name: home.people[caller.accountId] ?? caller.accountId, n: caller.n }))} />
          )}
        </section>
      </div>

      <section className="ck-sheet" aria-labelledby="recent-title">
        <div className="ck-section-head">
          <h2 className="ck-heading" id="recent-title">
            Recent activity
          </h2>
          <span className="ck-muted ck-small">Newest first. Each entry is chained to the one before it.</span>
        </div>
        {entries.length === 0 ? (
          <EmptyState title="The ledger is empty">Nothing has been recorded yet.</EmptyState>
        ) : (
          <ChainRail
            entries={entries}
            breakSeq={home.chain?.breakSeq ?? null}
            onSelect={(entry) => {
              const found = bySeq.get(entry.seq);
              const node = document.activeElement;
              if (found !== undefined) setSelected({ entry: found, y: node instanceof HTMLElement ? node.getBoundingClientRect().top : 0 });
            }}
          />
        )}
      </section>

      <Sample />

      <Drawer open={selected !== null} onClose={() => setSelected(null)} title={selected === null ? '' : `Ledger entry #${selected.entry.seq}`} anchorY={selected?.y ?? 0}>
        {selected !== null && <EntryDetail entry={selected.entry} home={home} />}
      </Drawer>
    </div>
  );
}

function EntryDetail({ entry, home }: { entry: RecentEntry; home: HomeData }) {
  return (
    <div className="ck-stack">
      <div className="ck-row">
        <Stamp verdict={entryVerdict(entry)} size="sm" enforced={entry.enforced}>
          {entryTitle(entry).replace(' (not enforced)', '')}
        </Stamp>
        {entry.sample && <SampleTag />}
      </div>
      <dl className="ck-form">
        <dt className="ck-label">When</dt>
        <dd>{when(entry.ts)}</dd>
        <dt className="ck-label">Event</dt>
        <dd>{EVENT_WORDS[entry.event] ?? entry.event}</dd>
        {entry.tool !== null && (
          <>
            <dt className="ck-label">Tool</dt>
            <dd>{toolName(entry.tool)}</dd>
          </>
        )}
        {(entry.issue ?? entry.project) !== null && (
          <>
            <dt className="ck-label">Target</dt>
            <dd className="ck-mono">{entry.issue ?? entry.project}</dd>
          </>
        )}
        <dt className="ck-label">By</dt>
        <dd>
          <Person id={entry.actor} people={home.people} />
        </dd>
        {entry.refSeq !== null && (
          <>
            <dt className="ck-label">Refers to</dt>
            <dd className="ck-mono">#{entry.refSeq}</dd>
          </>
        )}
        <dt className="ck-label">Hash</dt>
        <dd className="ck-mono">{entry.hash}</dd>
        <dt className="ck-label">Previous</dt>
        <dd className="ck-mono">{entry.prevHash}</dd>
      </dl>
    </div>
  );
}
