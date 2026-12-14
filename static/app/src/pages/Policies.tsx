import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button, Check, EmptyState, ErrorState, Icon, Notice, Stamp, Table, ago, when } from '../../../ui-kit/src';
import type { Verdict } from '../../../ui-kit/src';
import { TOOLS, api } from '../api';
import type { DraftOutcome, Effect, PolicyList, Rule, RuleDraft, StoredRule } from '../api';
import { CallComposer, DryRunResult, UPDATE_FIELDS, callReady, cleanCall, emptyCall, failedOn } from '../call';
import { Link, useNav } from '../router';
import { Loaded, Person, useNow } from '../shared';

/**
 * The rules, in the order they are asked. The lowest priority number goes first and the first
 * rule that matches a call decides it. Every change here is written to the ledger.
 */

const POLICIES = ['policies'] as const;

const EFFECT: Record<Effect, { verdict: Verdict; word: string; text: string }> = {
  allow: { verdict: 'cleared', word: 'Allow', text: 'The change is made at once.' },
  hold: { verdict: 'held', word: 'Hold', text: 'The change waits for a human to approve it.' },
  refuse: { verdict: 'refused', word: 'Refuse', text: 'The change is not made and cannot be approved.' },
};

const SIGNALS = [
  'target.hidden-text',
  'target.ai-instruction',
  'target.encoded-blob',
  'payload.secret',
  'payload.hidden-text',
  'payload.ai-instruction',
  'payload.external-url-data',
  'payload.oversize',
] as const;

const CATEGORIES = [
  { key: 'new', label: 'To do' },
  { key: 'indeterminate', label: 'In progress' },
  { key: 'done', label: 'Done' },
] as const;

const any = (list: readonly string[]): boolean => list.length === 0 || list.includes('*');

/** A rule's conditions as one line of words. */
function matchWords(rule: Rule): string {
  const parts: string[] = [];
  const m = rule.match;
  if (!any(m.tools)) parts.push(m.tools.join(', '));
  if (!any(m.projects)) parts.push(`in ${m.projects.join(', ')}`);
  if (!any(m.issueTypes)) parts.push(`type ${m.issueTypes.join(', ')}`);
  if (!any(m.actorGroups)) parts.push(`callers in ${m.actorGroups.join(', ')}`);
  if (m.fields.length > 0) parts.push(`field ${m.fields.join(', ')}`);
  if (m.targetStatuses.length > 0) parts.push(`to ${m.targetStatuses.join(', ')}`);
  if (m.targetStatusCategories.length > 0) parts.push(`to a ${m.targetStatusCategories.join(' or ')} status`);
  if (m.signals.length > 0) parts.push(`signal ${m.signals.join(', ')}`);
  return parts.length === 0 ? 'Every call' : parts.join('; ');
}

/* ---------- The list ---------- */

function Row({ stored, people, now, onSave, busy }: { stored: StoredRule; people: PolicyList['people']; now: number; onSave: (rule: Rule) => void; busy: boolean }) {
  const { rule } = stored;
  const [priority, setPriority] = useState(String(rule.priority));
  const effect = EFFECT[rule.effect];
  const commit = (): void => {
    const value = Number(priority);
    if (priority.trim() === '' || !Number.isInteger(value) || value < 0 || value > 1_000_000) setPriority(String(rule.priority));
    else if (value !== rule.priority) onSave({ ...rule, priority: value });
  };
  return (
    <tr>
      <td>
        <input
          className="ck-input short num"
          type="number"
          min={0}
          max={1_000_000}
          step={1}
          aria-label={`Priority of ${rule.name}`}
          value={priority}
          disabled={busy}
          onChange={(event) => setPriority(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => (event.key === 'Enter' ? event.currentTarget.blur() : undefined)}
        />
      </td>
      <td>
        <Link to={`/policies/${rule.id}`} className="ck-link">
          {rule.name}
        </Link>
        <div className="ck-small ck-muted">{matchWords(rule)}</div>
      </td>
      <td>
        <Stamp verdict={effect.verdict} size="sm">
          {effect.word}
        </Stamp>
        {rule.rateCap !== null && (
          <div className="ck-small ck-muted">
            {rule.rateCap.max} per {rule.rateCap.windowMinutes} min, then hold
          </div>
        )}
      </td>
      <td>
        <Check checked={rule.enabled} disabled={busy} onChange={(enabled) => onSave({ ...rule, enabled })}>
          <span className="ck-sr">{rule.name}: </span>
          {rule.enabled ? 'On' : 'Off'}
        </Check>
      </td>
      <td>{stored.lastMatchedAt === null ? <span className="ck-muted">Never</span> : <span title={when(stored.lastMatchedAt)}>{ago(stored.lastMatchedAt, now)}</span>}</td>
      <td className="ck-small">
        {when(stored.updatedAt)}
        <div className="ck-muted">
          <Person id={stored.updatedBy} people={people} />
        </div>
      </td>
    </tr>
  );
}

function List() {
  const client = useQueryClient();
  const now = useNow(30_000);
  const list = useQuery({ queryKey: POLICIES, queryFn: api.listPolicies });
  // A change that was not saved must not stay in its row's box as if it had been: the rows
  // are rebuilt from what is stored each time a save fails.
  const [failures, setFailures] = useState(0);
  const save = useMutation({
    mutationFn: (rule: Rule) => api.savePolicy(rule),
    onSettled: (data, error) => {
      if (error !== null || data?.ok !== true) setFailures((n) => n + 1);
      return client.invalidateQueries({ queryKey: POLICIES });
    },
  });

  return (
    <div className="ck-stack lg">
      <header className="ck-row between top">
        <div className="ck-stack sm">
          <h1 className="ck-title">Policies</h1>
          <p className="ck-muted measure">Rules are asked in priority order, lowest number first. The first rule that matches a call decides it. Every change here is recorded in the ledger.</p>
        </div>
        <Link to="/policies/new" className="ck-button primary">
          <Icon name="plus" /> New rule
        </Link>
      </header>
      {save.data !== undefined && !save.data.ok && (
        <Notice tone="refused" icon="alert">
          {save.data.reason}
        </Notice>
      )}
      {save.isError && (
        <Notice tone="refused" icon="alert">
          The change did not reach Clearance. The list below shows what is stored.
        </Notice>
      )}
      <p className="ck-sr" role="status">
        {save.isPending ? 'Saving the rule.' : save.data?.ok === true ? 'Saved. The change is in the ledger.' : ''}
      </p>
      <Loaded query={list} loading="Loading the rules">
        {(data) =>
          data.rules.length === 0 ? (
            <EmptyState
              title="There are no rules"
              action={
                <Link to="/policies/new" className="ck-button">
                  <Icon name="plus" /> Write the first rule
                </Link>
              }
            >
              With no rules, every call gets the default effect: {EFFECT[data.defaultEffect].word.toLowerCase()}.
            </EmptyState>
          ) : (
            <>
              <div className="ck-sheet flush">
                <Table caption="Rules in evaluation order" head={[{ label: 'Priority' }, { label: 'Rule' }, { label: 'Effect' }, { label: 'Enabled' }, { label: 'Last matched' }, { label: 'Changed' }]}>
                  {data.rules.map((stored) => (
                    <Row key={`${stored.rule.id}:${stored.rule.priority}:${failures}`} stored={stored} people={data.people} now={now} busy={save.isPending} onSave={(rule) => save.mutate(rule)} />
                  ))}
                </Table>
              </div>
              <p className="ck-muted ck-small">
                A call that no rule matches gets the default effect, <strong>{EFFECT[data.defaultEffect].word.toLowerCase()}</strong>. Change it in{' '}
                <Link to="/settings" className="ck-link">
                  Settings
                </Link>
                .
              </p>
            </>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- The editor ---------- */

interface Form {
  name: string;
  enabled: boolean;
  priority: string;
  effect: Effect;
  reason: string;
  tools: string[];
  projects: string;
  issueTypes: string;
  actorGroups: string;
  targetStatuses: string;
  targetStatusCategories: string[];
  fields: string[];
  signals: string[];
  capOn: boolean;
  capMax: string;
  capWindow: string;
}

const listText = (list: readonly string[]): string => (any(list) ? '' : list.join(', '));
const textList = (text: string): string[] =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
const anyOr = (list: string[]): string[] => (list.length === 0 ? ['*'] : list);

function toForm(rule: Rule | null, nextPriority: number): Form {
  if (rule === null) {
    return {
      name: '',
      enabled: true,
      priority: String(nextPriority),
      effect: 'hold',
      reason: '',
      tools: [],
      projects: '',
      issueTypes: '',
      actorGroups: '',
      targetStatuses: '',
      targetStatusCategories: [],
      fields: [],
      signals: [],
      capOn: false,
      capMax: '20',
      capWindow: '60',
    };
  }
  return {
    name: rule.name,
    enabled: rule.enabled,
    priority: String(rule.priority),
    effect: rule.effect,
    reason: rule.reason,
    tools: any(rule.match.tools) ? [] : rule.match.tools,
    projects: listText(rule.match.projects),
    issueTypes: listText(rule.match.issueTypes),
    actorGroups: listText(rule.match.actorGroups),
    targetStatuses: rule.match.targetStatuses.join(', '),
    targetStatusCategories: rule.match.targetStatusCategories,
    fields: rule.match.fields,
    signals: rule.match.signals,
    capOn: rule.rateCap !== null,
    capMax: String(rule.rateCap?.max ?? 20),
    capWindow: String(rule.rateCap?.windowMinutes ?? 60),
  };
}

function toRule(form: Form, id: string | null): RuleDraft {
  return {
    ...(id === null ? {} : { id }),
    name: form.name,
    enabled: form.enabled,
    priority: Number(form.priority),
    match: {
      tools: anyOr(form.tools),
      projects: anyOr(textList(form.projects).map((key) => key.toUpperCase())),
      issueTypes: anyOr(textList(form.issueTypes)),
      actorGroups: anyOr(textList(form.actorGroups)),
      targetStatuses: textList(form.targetStatuses),
      targetStatusCategories: form.targetStatusCategories,
      fields: form.fields,
      signals: form.signals,
    },
    effect: form.effect,
    reason: form.reason,
    rateCap: form.capOn ? { max: Number(form.capMax), windowMinutes: Number(form.capWindow) } : null,
  };
}

/** What stops this form being saved, in words, or null. The server checks again. */
function problem(form: Form): string | null {
  const whole = (text: string, min: number, max: number): boolean => /^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max;
  if (form.name.trim() === '') return 'Give the rule a name.';
  if (!whole(form.priority, 0, 1_000_000)) return 'Priority must be a whole number from 0 to 1,000,000.';
  if (form.reason.trim() === '') return 'Give the reason. It is what the agent and the approver are told.';
  if (form.capOn && (!whole(form.capMax, 1, 100_000) || !whole(form.capWindow, 1, 10_080))) return 'A rate cap needs a number of calls (1 or more) and a window in minutes (1 to 10,080).';
  return null;
}

function Boxes({
  legend,
  hint,
  options,
  value,
  onChange,
}: {
  legend: string;
  hint?: string;
  options: ReadonlyArray<{ key: string; label: string }>;
  value: readonly string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="ck-stack sm">
      <fieldset className="ck-checks">
        <legend className="ck-label">{legend}</legend>
        {options.map((option) => (
          <Check key={option.key} checked={value.includes(option.key)} onChange={(on) => onChange(on ? [...value, option.key] : value.filter((key) => key !== option.key))}>
            {option.label}
          </Check>
        ))}
      </fieldset>
      {hint !== undefined && <span className="ck-small ck-muted">{hint}</span>}
    </div>
  );
}

function Text({ label, hint, value, onChange, placeholder }: { label: string; hint?: string; value: string; onChange: (next: string) => void; placeholder?: string }) {
  const id = useId();
  return (
    <div className="ck-field">
      <label className="ck-label" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="ck-input" type="text" autoComplete="off" spellCheck={false} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      {hint !== undefined && <span className="ck-hint">{hint}</span>}
    </div>
  );
}

const DRAFT_WORDS: Record<DraftOutcome['outcome'], string> = {
  match: 'This rule matches the call and decides it.',
  disabled: 'This rule is switched off, so it is skipped.',
  'not-reached': 'An earlier rule decided the call, so this rule was never asked.',
  'no-match': 'This rule does not match the call.',
};

function TestRule({ rule, blocked }: { rule: RuleDraft; blocked: string | null }) {
  const [call, setCall] = useState(emptyCall());
  const test = useMutation({ mutationFn: () => api.dryRun(cleanCall(call), rule) });
  const result = test.data;
  // A result belongs to the rule and the call it was run with. Once either changes it is
  // marked as old, not left looking current.
  const [tested, setTested] = useState<string | null>(null);
  const current = JSON.stringify([rule, cleanCall(call)]);
  const old = result !== undefined && tested !== null && tested !== current;
  return (
    <section className="ck-sheet ck-stack" aria-labelledby="test-title">
      <div className="ck-section-head">
        <h2 className="ck-heading" id="test-title">
          Test this rule
        </h2>
        <span className="ck-muted ck-small">Against a sample call, with the stored rules. Nothing is saved or written.</span>
      </div>
      <div className="ck-grid two">
        <div className="ck-stack">
          <CallComposer value={call} onChange={setCall} />
          <div>
            <Button
              disabled={blocked !== null || !callReady(call) || test.isPending}
              onClick={() => {
                setTested(current);
                test.mutate();
              }}
            >
              <Icon name="flask" /> Test against this call
            </Button>
          </div>
          {blocked !== null && <p className="ck-small ck-muted">{blocked}</p>}
        </div>
        <div className="ck-stack" aria-live="polite">
          {test.isPending && <p className="ck-muted">Testing{'\u{2026}'}</p>}
          {old && !test.isPending && <Notice icon="info">This result is for the rule and the call as they were before your last change. Test again to see the new one.</Notice>}
          {test.isError && <ErrorState title="The test did not complete" reason="The request did not reach Clearance." onRetry={() => test.mutate()} />}
          {result === undefined && !test.isPending && !test.isError && <p className="ck-muted">Fill in a call an agent might make, and see whether this rule would decide it.</p>}
          {result !== undefined && !test.isPending && !result.ok && (
            <Notice tone="held" icon="alert">
              {result.reason}
            </Notice>
          )}
          {result !== undefined && !test.isPending && result.ok && (
            <>
              {result.draft !== null && (
                <Notice tone={result.draft.outcome === 'match' ? 'cleared' : 'neutral'} icon={result.draft.outcome === 'match' ? 'check' : 'info'}>
                  {DRAFT_WORDS[result.draft.outcome]}
                  {result.draft.outcome === 'no-match' && ` It fails on ${failedOn(result.draft.failedOn)}.`}
                </Notice>
              )}
              <DryRunResult result={result} draftId={rule.id ?? 'draft'} />
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function Editor({ stored, nextPriority }: { stored: StoredRule | null; nextPriority: number }) {
  const client = useQueryClient();
  const { go } = useNav();
  const fieldIds = useId();
  const id = stored?.rule.id ?? null;
  const [form, setForm] = useState<Form>(() => toForm(stored?.rule ?? null, nextPriority));
  const [confirming, setConfirming] = useState(false);
  const set = <K extends keyof Form>(key: K, value: Form[K]): void => setForm((current) => ({ ...current, [key]: value }));
  const blocked = problem(form);
  const rule = toRule(form, id);

  const done = async (): Promise<void> => {
    await client.invalidateQueries({ queryKey: POLICIES });
    go('/policies');
  };
  const save = useMutation({ mutationFn: () => api.savePolicy(rule), onSuccess: (result) => (result.ok ? done() : undefined) });
  const remove = useMutation({ mutationFn: () => api.deletePolicy(id ?? ''), onSuccess: (result) => (result.ok ? done() : undefined) });
  const failed = [save.data, remove.data].find((result) => result !== undefined && !result.ok);

  return (
    <div className="ck-stack lg">
      <div>
        <Link to="/policies" className="ck-link">
          <Icon name="back" /> Policies
        </Link>
      </div>
      <header className="ck-row between">
        <h1 className="ck-title">{stored === null ? 'New rule' : 'Edit rule'}</h1>
        <Stamp verdict={EFFECT[form.effect].verdict}>{EFFECT[form.effect].word}</Stamp>
      </header>

      <section className="ck-sheet ck-stack" aria-labelledby="rule-title">
        <div className="ck-section-head">
          <h2 className="ck-heading" id="rule-title">
            The rule
          </h2>
          <Check checked={form.enabled} onChange={(on) => set('enabled', on)}>
            Enabled
          </Check>
        </div>
        <Text label="Name" value={form.name} onChange={(value) => set('name', value)} />
        <div className="ck-field">
          <label className="ck-label" htmlFor={`${fieldIds}-priority`}>
            Priority
          </label>
          <input id={`${fieldIds}-priority`} className="ck-input short num" type="number" min={0} max={1_000_000} step={1} value={form.priority} onChange={(event) => set('priority', event.target.value)} />
          <span className="ck-hint">Lower numbers are asked first.</span>
        </div>
        <fieldset className="choices">
          <legend className="ck-label">Effect</legend>
          {(Object.keys(EFFECT) as Effect[]).map((effect) => (
            <label key={effect} className="ck-choice">
              <input type="radio" name={`${fieldIds}-effect`} checked={form.effect === effect} onChange={() => set('effect', effect)} />
              <span>
                <strong>{EFFECT[effect].word}</strong>
                <span className="ck-small ck-muted"> {EFFECT[effect].text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="ck-field">
          <label className="ck-label" htmlFor={`${fieldIds}-reason`}>
            Reason
          </label>
          <textarea id={`${fieldIds}-reason`} className="ck-textarea" maxLength={500} value={form.reason} onChange={(event) => set('reason', event.target.value)} />
          <span className="ck-hint">Shown to the agent, the requester and the approver, and kept with the request.</span>
        </div>
      </section>

      <section className="ck-sheet ck-stack" aria-labelledby="match-title">
        <div className="ck-section-head">
          <h2 className="ck-heading" id="match-title">
            When it applies
          </h2>
          <span className="ck-muted ck-small">Every condition you fill in must hold. A condition left empty is not checked.</span>
        </div>
        <Boxes legend="Tools" hint="None ticked means any tool." options={TOOLS.map((tool) => ({ key: tool, label: tool }))} value={form.tools} onChange={(next) => set('tools', next)} />
        <div className="ck-grid two">
          <Text label="Projects" hint="Project keys, separated by commas. Empty means any project." placeholder="PROJ, OPS" value={form.projects} onChange={(value) => set('projects', value)} />
          <Text label="Issue types" hint="Names, separated by commas. Empty means any type." placeholder="Bug, Task" value={form.issueTypes} onChange={(value) => set('issueTypes', value)} />
          <Text
            label="Caller's groups"
            hint="Matches when the person the agent acts for is in any of these Jira groups. Empty means anyone."
            value={form.actorGroups}
            onChange={(value) => set('actorGroups', value)}
          />
          <Text
            label="Target statuses"
            hint="For transitions: the status the issue would move to. Empty means not checked."
            placeholder="Done, Closed"
            value={form.targetStatuses}
            onChange={(value) => set('targetStatuses', value)}
          />
        </div>
        <Boxes
          legend="Target status category"
          hint="For transitions. None ticked means not checked."
          options={CATEGORIES}
          value={form.targetStatusCategories}
          onChange={(next) => set('targetStatusCategories', next)}
        />
        <Boxes legend="Fields" hint="For field updates. None ticked means not checked." options={UPDATE_FIELDS.map((field) => ({ key: field, label: field }))} value={form.fields} onChange={(next) => set('fields', next)} />
        <Boxes
          legend="Signals"
          hint="Matches when any ticked signal fired. target.* is text already on the issue; payload.* is what the agent wants to write. None ticked means signals are ignored."
          options={SIGNALS.map((signal) => ({ key: signal, label: signal }))}
          value={form.signals}
          onChange={(next) => set('signals', next)}
        />
      </section>

      <section className="ck-sheet ck-stack" aria-labelledby="cap-title">
        <div className="ck-section-head">
          <h2 className="ck-heading" id="cap-title">
            Rate cap
          </h2>
          <Check checked={form.capOn} onChange={(on) => set('capOn', on)}>
            Use a rate cap
          </Check>
        </div>
        <p className="ck-muted measure">
          Once one person{'\u{2019}'}s agents have had this many calls of one tool decided inside the window, further calls this rule would allow are held instead.
        </p>
        {form.capOn && (
          <div className="ck-row">
            <div className="ck-field">
              <label className="ck-label" htmlFor={`${fieldIds}-max`}>
                Calls
              </label>
              <input id={`${fieldIds}-max`} className="ck-input short num" type="number" min={1} max={100_000} value={form.capMax} onChange={(event) => set('capMax', event.target.value)} />
            </div>
            <div className="ck-field">
              <label className="ck-label" htmlFor={`${fieldIds}-window`}>
                Window, minutes
              </label>
              <input id={`${fieldIds}-window`} className="ck-input short num" type="number" min={1} max={10_080} value={form.capWindow} onChange={(event) => set('capWindow', event.target.value)} />
            </div>
          </div>
        )}
      </section>

      <TestRule rule={rule} blocked={blocked} />

      {failed !== undefined && !failed.ok && (
        <Notice tone="refused" icon="alert">
          {failed.reason}
        </Notice>
      )}
      {(save.isError || remove.isError) && (
        <Notice tone="refused" icon="alert">
          The change did not reach Clearance, so it may not have been stored. Open the list to see what is stored.
        </Notice>
      )}
      <div className="ck-row between">
        <div className="ck-row">
          <Button variant="primary" disabled={blocked !== null || save.isPending || remove.isPending} onClick={() => save.mutate()}>
            <Icon name="check" /> {stored === null ? 'Create rule' : 'Save changes'}
          </Button>
          <Link to="/policies" className="ck-button quiet">
            Cancel
          </Link>
          {blocked !== null && <span className="ck-small ck-muted">{blocked}</span>}
        </div>
        {stored !== null &&
          (confirming ? (
            <div className="ck-row" role="group" aria-label="Delete this rule?">
              <span className="ck-small" role="status">
                Delete this rule? The deletion is recorded in the ledger.
              </span>
              <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
                <Icon name="trash" /> Delete
              </Button>
              {/* Focus lands on the safe answer; the button that opened this row is gone. */}
              <Button variant="quiet" autoFocus onClick={() => setConfirming(false)}>
                Keep it
              </Button>
            </div>
          ) : (
            <Button variant="quiet" onClick={() => setConfirming(true)}>
              <Icon name="trash" /> Delete rule
            </Button>
          ))}
      </div>
    </div>
  );
}

function EditorPage({ id }: { id: string | null }) {
  const list = useQuery({ queryKey: POLICIES, queryFn: api.listPolicies });
  return (
    <Loaded query={list} loading="Loading the rule">
      {(data) => {
        const stored = id === null ? null : (data.rules.find((candidate) => candidate.rule.id === id) ?? null);
        if (id !== null && stored === null) {
          return (
            <EmptyState
              title="There is no rule here"
              action={
                <Link to="/policies" className="ck-button">
                  <Icon name="back" /> Back to the rules
                </Link>
              }
            >
              It may have been deleted.
            </EmptyState>
          );
        }
        const highest = data.rules.reduce((max, candidate) => Math.max(max, candidate.rule.priority), 0);
        return <Editor key={id ?? 'new'} stored={stored} nextPriority={Math.min(1_000_000, highest + 10)} />;
      }}
    </Loaded>
  );
}

/** `rule` is null for the list, "new" for a new rule, or the id of the rule to edit. */
export function Policies({ rule }: { rule: string | null }) {
  if (rule === null) return <List />;
  return <EditorPage id={rule === 'new' ? null : rule} />;
}
