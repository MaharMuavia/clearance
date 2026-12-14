import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { Button, ChainRail, Drawer, EmptyState, ErrorState, Icon, NoPermission, Notice, Stamp, plural, saveFile, shortId, toCsv, toolName, when } from '../../../ui-kit/src';
import { TOOLS, api } from '../api';
import type { CheckpointView, EntryView, Json, LedgerFilters, LedgerMeta, People, VerifyView } from '../api';
import { EntryRecord, entryVerdict, entryWord, railEntry } from '../entries';
import { Link } from '../router';
import { Loaded, OutcomeNotice, SampleTag, useNow } from '../shared';

/**
 * The ledger: every decision, approval, execution, revert and settings change, each chained
 * to the one before it. Approvers and admins see all of it; everyone else sees the entries of
 * projects they can browse. The server applies that rule, not this page.
 */

const LEDGER = 'ledger';
const EXPORT_PAGE = 200;
const EXPORT_LIMIT = 5000;

interface Form {
  project: string;
  actor: string;
  tool: string;
  decision: string;
  from: string;
  to: string;
}

const NO_FILTER: Form = { project: '', actor: '', tool: '', decision: '', from: '', to: '' };

/** A day picked in a date field, as local midnight in epoch milliseconds. */
const dayStart = (day: string): number | null => {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00`).getTime() : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

function toFilters(form: Form): LedgerFilters {
  const from = dayStart(form.from);
  const to = dayStart(form.to);
  return {
    ...(form.project === '' ? {} : { project: form.project }),
    ...(form.actor === '' ? {} : { actor: form.actor }),
    ...(form.tool === '' ? {} : { tool: form.tool }),
    ...(form.decision === '' ? {} : { decision: form.decision }),
    ...(from === null ? {} : { from }),
    // "To" includes the whole of that day.
    ...(to === null ? {} : { to: to + 86_400_000 }),
  };
}

/* ---------- Filters ---------- */

function Filters({ form, onChange, meta, actors }: { form: Form; onChange: (next: Form) => void; meta: LedgerMeta; actors: People }) {
  const id = useId();
  const set = (key: keyof Form, value: string): void => onChange({ ...form, [key]: value });
  const select = (key: keyof Form, label: string, anyLabel: string, options: ReadonlyArray<{ value: string; label: string }>) => (
    <div className="ck-field">
      <label className="ck-label" htmlFor={`${id}-${key}`}>
        {label}
      </label>
      <select id={`${id}-${key}`} className="ck-select" value={form[key]} onChange={(event) => set(key, event.target.value)}>
        <option value="">{anyLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
  const date = (key: 'from' | 'to', label: string) => (
    <div className="ck-field">
      <label className="ck-label" htmlFor={`${id}-${key}`}>
        {label}
      </label>
      <input id={`${id}-${key}`} className="ck-input" type="date" value={form[key]} onChange={(event) => set(key, event.target.value)} />
    </div>
  );
  const people = Object.entries(actors)
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const filtered = Object.values(form).some((value) => value !== '');

  return (
    <section className="ck-sheet ck-stack" aria-label="Filters">
      <div className="ck-filters">
        {select(
          'project',
          'Project',
          'Any project',
          meta.projects.map((project) => ({ value: project.key, label: `${project.key} ${project.name}` })),
        )}
        {select('actor', 'Actor', 'Anyone', people)}
        {select(
          'tool',
          'Tool',
          'Any tool',
          TOOLS.map((tool) => ({ value: tool, label: toolName(tool) })),
        )}
        {select('decision', 'Verdict', 'Any verdict', [
          { value: 'cleared', label: 'Cleared' },
          { value: 'held', label: 'Held' },
          { value: 'refused', label: 'Refused' },
        ])}
        {date('from', 'From')}
        {date('to', 'To')}
      </div>
      {filtered && (
        <div>
          <Button variant="quiet" onClick={() => onChange(NO_FILTER)}>
            <Icon name="close" /> Clear filters
          </Button>
        </div>
      )}
    </section>
  );
}

/* ---------- Chain check and checkpoints ---------- */

const CHECKPOINT_WORDS: Record<CheckpointView['code'], { tone: 'cleared' | 'refused' | 'held'; text: (seq: number) => string }> = {
  MATCH: { tone: 'cleared', text: (seq) => `Match. Entry #${seq} still has the hash in this checkpoint, so the chain up to it has not been rewritten since the checkpoint was taken.` },
  MISMATCH: { tone: 'refused', text: (seq) => `Mismatch. Entry #${seq} now has a different hash from the one in this checkpoint. The chain has been rewritten since the checkpoint was taken.` },
  MISSING: { tone: 'refused', text: (seq) => `Missing. There is no entry #${seq} in the ledger now, though this checkpoint says there was one.` },
};

function Integrity({ meta }: { meta: LedgerMeta }) {
  const client = useQueryClient();
  const id = useId();
  const [text, setText] = useState('');
  const [unreadable, setUnreadable] = useState(false);
  const verify = useMutation({ mutationFn: api.verifyChain, onSuccess: () => client.invalidateQueries({ queryKey: ['ledger-meta'] }) });
  const compare = useMutation({ mutationFn: (checkpoint: Json) => api.checkCheckpoint(checkpoint) });
  const result: VerifyView | null = verify.data?.ok === true ? verify.data : null;
  const last = meta.lastCheck;

  const check = (): void => {
    let parsed: Json;
    try {
      parsed = JSON.parse(text) as Json;
    } catch {
      setUnreadable(true);
      return;
    }
    setUnreadable(false);
    compare.mutate(parsed);
  };

  return (
    <section className="ck-sheet ck-stack" aria-labelledby={`${id}-title`}>
      <div className="ck-section-head">
        <h2 className="ck-heading" id={`${id}-title`}>
          Chain integrity
        </h2>
        <Button disabled={verify.isPending} onClick={() => verify.mutate()}>
          <Icon name="link" /> {verify.isPending ? 'Verifying\u{2026}' : 'Verify chain'}
        </Button>
      </div>
      <p className="ck-muted measure">
        Each entry{'\u{2019}'}s hash covers its content and the hash of the entry before it. Verifying walks the whole chain and finds any stored entry that was edited, removed
        or reordered. It cannot show that the whole chain was not rewritten from the start: a checkpoint kept outside this app is what shows that.
      </p>

      {result === null && last !== null && (
        <div className="ck-row">
          <Stamp verdict={last.ok ? 'cleared' : 'refused'} size="sm">
            {last.ok ? 'Intact' : 'Broken'}
          </Stamp>
          <span className="ck-small ck-muted">
            Last checked {when(last.at)}: {plural(last.checked, 'entry', 'entries')}
            {last.ok ? '.' : `, broken at #${last.breakSeq ?? '?'}.`}
          </span>
        </div>
      )}
      {result === null && last === null && !verify.isPending && <p className="ck-small ck-muted">Not checked yet. The chain is also verified once a day.</p>}
      {verify.isError && <ErrorState title="The check did not complete" reason="The request did not reach Clearance." onRetry={() => verify.mutate()} />}
      {verify.data !== undefined && !verify.data.ok && (
        <Notice tone="refused" icon="alert">
          {verify.data.reason}
        </Notice>
      )}
      {result !== null && result.code === 'INTACT' && (
        <Notice tone="cleared" icon="check">
          <strong>Intact.</strong> {plural(result.checked, 'entry', 'entries')} checked at {when(result.at)}; every one links to the one before it.
          {result.checkpoint !== null && (
            <div className="ck-stack sm">
              <span>
                Checkpoint: entry <span className="ck-mono">#{result.checkpoint.seq}</span> <span className="ck-mono">{result.checkpoint.hash}</span>
              </span>
              <div>
                <Button
                  onClick={() => {
                    const checkpoint = result.checkpoint;
                    if (checkpoint !== null) saveFile(`clearance-checkpoint-${checkpoint.seq}.json`, 'application/json', `${JSON.stringify(checkpoint, null, 2)}\n`);
                  }}
                >
                  <Icon name="download" /> Download checkpoint
                </Button>
              </div>
              <span className="ck-small">Keep it somewhere this app cannot reach. Compare it here later to detect a rewrite.</span>
            </div>
          )}
        </Notice>
      )}
      {result !== null && result.code === 'BROKEN' && (
        <Notice tone="refused" icon="alert">
          <strong>Broken at entry #{result.break?.seq ?? '?'}.</strong> {result.break?.reason} {plural(result.checked, 'entry', 'entries')} before it verified. Nothing from
          it onward can be trusted until someone has looked.
        </Notice>
      )}

      <div className="ck-field">
        <label className="ck-label" htmlFor={`${id}-checkpoint`}>
          Verify a saved checkpoint
        </label>
        <textarea
          id={`${id}-checkpoint`}
          className="ck-textarea ck-mono"
          spellCheck={false}
          placeholder={'{ "seq": 42, "hash": "\u{2026}", "ts": 1765600000000 }'}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setUnreadable(false);
          }}
        />
        <span className="ck-hint">Paste the contents of a checkpoint file, or choose the file.</span>
      </div>
      <div className="ck-row">
        <input
          type="file"
          accept="application/json,.json"
          aria-label="Choose a checkpoint file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // A checkpoint is three short fields; anything long is not one, and is cut off.
            if (file !== undefined) {
              void file.text().then(
                (content) => setText(content.slice(0, 2000)),
                () => setText(''),
              );
            }
          }}
        />
        <Button disabled={text.trim() === '' || compare.isPending} onClick={check}>
          Compare with the ledger
        </Button>
      </div>
      {unreadable && (
        <Notice tone="held" icon="alert">
          That is not JSON. A checkpoint looks like the example in the box.
        </Notice>
      )}
      {compare.isError && <ErrorState title="The comparison did not complete" reason="The request did not reach Clearance." />}
      {compare.data !== undefined && !compare.data.ok && (
        <Notice tone="held" icon="alert">
          {compare.data.reason}
        </Notice>
      )}
      {compare.data?.ok === true && (
        <Notice tone={CHECKPOINT_WORDS[compare.data.code].tone} icon={compare.data.code === 'MATCH' ? 'check' : 'alert'}>
          {CHECKPOINT_WORDS[compare.data.code].text(compare.data.seq)} The checkpoint is dated {when(compare.data.ts)}.
        </Notice>
      )}
    </section>
  );
}

/* ---------- Export ---------- */

interface Collected {
  entries: EntryView[];
  people: People;
  truncated: boolean;
}

async function collect(filters: LedgerFilters): Promise<Collected> {
  const entries: EntryView[] = [];
  let people: People = {};
  let beforeSeq: number | undefined;
  for (;;) {
    const page = await api.queryLedger(filters, { limit: EXPORT_PAGE, ...(beforeSeq === undefined ? {} : { beforeSeq }) });
    if (!page.ok) throw new Error(page.reason);
    entries.push(...page.entries);
    people = { ...people, ...page.people };
    if (page.next === null) return { entries, people, truncated: false };
    if (entries.length >= EXPORT_LIMIT) return { entries, people, truncated: true };
    beforeSeq = page.next;
  }
}

const CSV_HEAD = ['seq', 'time', 'event', 'verdict', 'enforced', 'tool', 'project', 'issue', 'actor', 'actor_name', 'approver', 'agent_label', 'rule', 'request_id', 'ref_seq', 'payload_hash', 'prev_hash', 'hash', 'detail'];

function csvOf(data: Collected): string {
  return toCsv(
    CSV_HEAD,
    data.entries.map((entry) => [
      entry.seq,
      new Date(entry.ts).toISOString(),
      entry.event,
      entry.decision,
      entry.enforced,
      entry.tool,
      entry.project,
      entry.issue,
      entry.actor,
      data.people[entry.actor] ?? null,
      entry.approver,
      entry.agentLabel,
      entry.rule,
      entry.requestId,
      entry.refSeq,
      entry.payloadHash,
      entry.prevHash,
      entry.hash,
      JSON.stringify(entry.detail),
    ]),
  );
}

function Export({ filters, scope }: { filters: LedgerFilters; scope: LedgerMeta['scope'] }) {
  const key = JSON.stringify(filters);
  const gather = useMutation({ mutationFn: () => collect(filters) });
  const reset = gather.reset;
  // What was gathered belongs to the filters it was gathered with.
  useEffect(() => reset(), [key, reset]);
  const data = gather.data;
  const stamp = new Date().toISOString().slice(0, 10);

  if (data === undefined) {
    return (
      <div className="ck-row">
        <Button disabled={gather.isPending} onClick={() => gather.mutate()}>
          <Icon name="download" /> {gather.isPending ? 'Gathering entries\u{2026}' : 'Export'}
        </Button>
        {gather.isError && (
          <span className="ck-small v-refused urgent" role="alert">
            The export could not be gathered: {gather.error.message}
          </span>
        )}
      </div>
    );
  }
  return (
    <div className="ck-row" role="status">
      <span className="ck-small">
        {plural(data.entries.length, 'entry', 'entries')} ready{data.truncated ? ` (the newest ${EXPORT_LIMIT}; narrow the filters to export the rest)` : ''}.
      </span>
      {/* The Export button these replace had focus; it moves to the first of them. */}
      <Button
        autoFocus
        onClick={() =>
          saveFile(
            `clearance-ledger-${stamp}.json`,
            'application/json',
            `${JSON.stringify({ exportedAt: new Date().toISOString(), scope, filters, truncated: data.truncated, people: data.people, entries: data.entries }, null, 2)}\n`,
          )
        }
      >
        <Icon name="download" /> JSON
      </Button>
      <Button onClick={() => saveFile(`clearance-ledger-${stamp}.csv`, 'text/csv', csvOf(data))}>
        <Icon name="download" /> CSV
      </Button>
    </div>
  );
}

/* ---------- The page ---------- */

function EntryDrawer({ entry, people, canRevert }: { entry: EntryView; people: People; canRevert: boolean }) {
  const client = useQueryClient();
  const revert = useMutation({ mutationFn: () => api.revert(entry.seq), onSuccess: () => client.invalidateQueries() });
  return (
    <div className="ck-stack">
      <div className="ck-row">
        <Stamp verdict={entryVerdict(entry)} size="sm" enforced={entry.enforced}>
          {entryWord(entry)}
        </Stamp>
        {entry.sample && <SampleTag />}
      </div>
      <EntryRecord entry={entry} people={people} />
      {entry.requestId !== null && (
        <div>
          <Link to={`/approvals/${entry.requestId}`} className="ck-link">
            Open the held change <Icon name="chevron" />
          </Link>
        </div>
      )}
      {entry.revert === 'reverted' && (
        <p className="ck-muted">
          <Icon name="undo" /> This change has been reverted.
        </p>
      )}
      {entry.revert === 'available' && canRevert && (
        <div className="ck-stack sm">
          <div>
            <Button disabled={revert.isPending} onClick={() => revert.mutate()}>
              <Icon name="undo" /> {revert.isPending ? 'Reverting\u{2026}' : 'Revert this change'}
            </Button>
          </div>
          <span className="ck-small ck-muted">Puts the previous value back, unless someone has changed it since. The revert is itself recorded.</span>
        </div>
      )}
      <OutcomeNotice outcome={revert.data ?? null} />
      {revert.isError && (
        <OutcomeNotice outcome={{ ok: false, code: 'ERROR', reason: 'The revert did not reach Clearance, so it may not have happened. Reload before trying again.' }} />
      )}
    </div>
  );
}

function Entries({ meta }: { meta: LedgerMeta }) {
  const now = useNow(30_000);
  const [form, setForm] = useState<Form>(NO_FILTER);
  const [actors, setActors] = useState<People>({});
  const [selected, setSelected] = useState<{ seq: number; y: number } | null>(null);
  const filters = toFilters(form);
  const list = useInfiniteQuery({
    queryKey: [LEDGER, filters],
    queryFn: ({ pageParam }) => api.queryLedger(filters, pageParam === null ? {} : { beforeSeq: pageParam }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => (last.ok ? last.next : null),
  });

  const pages = list.data?.pages ?? [];
  const refused = pages.find((page) => !page.ok);
  const entries = pages.flatMap((page) => (page.ok ? page.entries : []));
  const people = Object.assign({}, ...pages.map((page) => (page.ok ? page.people : {}))) as People;
  const seen = entries.map((entry) => entry.actor).join(',');

  // Everyone seen so far stays in the Actor filter, so narrowing the list does not empty it.
  useEffect(() => {
    setActors((known) => {
      const next = { ...known };
      for (const entry of entries) if (entry.actor !== 'system') next[entry.actor] = people[entry.actor] ?? next[entry.actor] ?? shortId(entry.actor);
      return Object.keys(next).length === Object.keys(known).length && Object.entries(next).every(([id, name]) => known[id] === name) ? known : next;
    });
    // `seen` stands for the entries and their names.
  }, [seen]);

  const chosen = selected === null ? null : (entries.find((entry) => entry.seq === selected.seq) ?? null);
  const filtered = Object.values(form).some((value) => value !== '');

  return (
    <>
      <Filters form={form} onChange={setForm} meta={meta} actors={actors} />

      <section className="ck-sheet ck-stack" aria-labelledby="entries-title">
        <div className="ck-section-head">
          <h2 className="ck-heading" id="entries-title">
            Entries
          </h2>
          <Export filters={filters} scope={meta.scope} />
        </div>
        {list.isPending ? (
          <p className="ck-muted" role="status">
            Loading entries{'\u{2026}'}
          </p>
        ) : list.isError && entries.length === 0 ? (
          <ErrorState reason="The ledger could not be read." onRetry={() => void list.refetch()} busy={list.isFetching} />
        ) : refused !== undefined && !refused.ok ? (
          <ErrorState reason={refused.reason} onRetry={() => void list.refetch()} />
        ) : entries.length === 0 ? (
          <EmptyState title={filtered ? 'No entry matches these filters' : 'The ledger is empty'}>
            {filtered ? 'Widen the filters to see more.' : meta.scope === 'all' ? 'Entries appear here as soon as an agent calls a Clearance tool.' : 'There are no entries yet for the projects you can browse.'}
          </EmptyState>
        ) : (
          <>
            <ChainRail
              entries={entries.map((entry) =>
                railEntry(
                  entry,
                  now,
                  <>
                    {entry.actor !== 'system' && <span>{people[entry.actor] ?? shortId(entry.actor)}</span>}
                    {entry.revert === 'available' && <span>Can be reverted</span>}
                    {entry.revert === 'reverted' && <span>Reverted</span>}
                  </>,
                ),
              )}
              breakSeq={meta.lastCheck?.breakSeq ?? null}
              onSelect={(entry) => {
                const node = document.activeElement;
                setSelected({ seq: entry.seq, y: node instanceof HTMLElement ? node.getBoundingClientRect().top : 0 });
              }}
            />
            <div className="ck-row between">
              <span className="ck-small ck-muted" role="status">
                {plural(entries.length, 'entry', 'entries')} shown, newest first{list.hasNextPage ? '' : '. That is all of them'}.
              </span>
              {list.isError && (
                <span className="ck-small v-refused urgent" role="alert">
                  More entries could not be loaded. The ones above are still good.
                </span>
              )}
              {list.hasNextPage && (
                <Button disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                  {list.isFetchingNextPage ? 'Loading\u{2026}' : 'Load older entries'}
                </Button>
              )}
            </div>
          </>
        )}
      </section>

      <Drawer open={chosen !== null} onClose={() => setSelected(null)} title={chosen === null ? '' : `Ledger entry #${chosen.seq}`} anchorY={selected?.y ?? 0}>
        {chosen !== null && <EntryDrawer key={chosen.seq} entry={chosen} people={people} canRevert={meta.canVerify} />}
      </Drawer>
    </>
  );
}

export function Ledger() {
  const meta = useQuery({ queryKey: ['ledger-meta'], queryFn: api.ledgerMeta });
  return (
    <div className="ck-stack lg">
      <header className="ck-stack sm">
        <h1 className="ck-title">Ledger</h1>
        <p className="ck-muted measure">Everything Clearance decided and did, newest first. Entries hold who, what, where and the verdict; they never hold the content of an issue.</p>
      </header>
      <Loaded query={meta} loading="Opening the ledger">
        {(data) => (
          <>
            {data.scope === 'projects' && (
              <Notice icon="info">You are seeing the entries of projects you can browse. Approvers and Jira admins see the whole ledger, and only they can verify the chain or revert a change.</Notice>
            )}
            {data.scope === 'projects' && data.projects.length === 0 ? <NoPermission>You cannot browse any project, so there is nothing here for you to see.</NoPermission> : <Entries meta={data} />}
            {data.canVerify && <Integrity meta={data} />}
          </>
        )}
      </Loaded>
    </div>
  );
}
