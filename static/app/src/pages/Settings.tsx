import { view } from '@forge/bridge';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Check, Icon, Notice, Table, plural } from '../../../ui-kit/src';
import { api } from '../api';
import type { EditableSettings, Effect, SettingsView } from '../api';
import { Link } from '../router';
import { Loaded } from '../shared';

/**
 * Site settings, for Jira admins. Each save is one ledger entry listing what changed, written
 * before the new values are stored. Below the form: how to connect an AI client or a Rovo agent.
 */

const SETTINGS = ['settings'] as const;
const ADMINS_ONLY = '';

interface Form {
  mode: EditableSettings['mode'];
  defaultEffect: Effect;
  holdExpiryHours: string;
  approversGroup: string;
  fourEyes: boolean;
  notifyApprovers: boolean;
  snapshotRetentionDays: string;
  reviewBoard: boolean;
  boardModel: string;
  boardTokenBudget: string;
}

const toForm = (settings: EditableSettings): Form => ({
  mode: settings.mode,
  defaultEffect: settings.defaultEffect,
  holdExpiryHours: String(settings.holdExpiryHours),
  approversGroup: settings.approversGroup ?? ADMINS_ONLY,
  fourEyes: settings.fourEyes,
  notifyApprovers: settings.notifyApprovers,
  snapshotRetentionDays: String(settings.snapshotRetentionDays),
  reviewBoard: settings.reviewBoard,
  boardModel: settings.boardModel,
  boardTokenBudget: String(settings.boardTokenBudget),
});

const whole = (text: string, min: number, max: number): boolean => /^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max;

function problem(form: Form): string | null {
  if (!whole(form.holdExpiryHours, 1, 720)) return 'Hold expiry must be a whole number of hours from 1 to 720.';
  if (!whole(form.snapshotRetentionDays, 1, 365)) return 'Snapshot retention must be a whole number of days from 1 to 365.';
  if (!whole(form.boardTokenBudget, 0, 200_000)) return 'The token budget must be a whole number from 0 to 200,000.';
  return null;
}

/** Only what differs from what is stored, so the ledger entry lists only real changes. */
function patchOf(form: Form, stored: EditableSettings): Partial<EditableSettings> {
  const next: EditableSettings = {
    mode: form.mode,
    defaultEffect: form.defaultEffect,
    holdExpiryHours: Number(form.holdExpiryHours),
    approversGroup: form.approversGroup === ADMINS_ONLY ? null : form.approversGroup,
    fourEyes: form.fourEyes,
    notifyApprovers: form.notifyApprovers,
    snapshotRetentionDays: Number(form.snapshotRetentionDays),
    reviewBoard: form.reviewBoard,
    boardModel: form.boardModel,
    boardTokenBudget: Number(form.boardTokenBudget),
  };
  const keys = Object.keys(next) as Array<keyof EditableSettings>;
  return Object.fromEntries(keys.filter((key) => next[key] !== stored[key]).map((key) => [key, next[key]])) as Partial<EditableSettings>;
}

const WORDS: Record<keyof EditableSettings, string> = {
  mode: 'mode',
  defaultEffect: 'default effect',
  holdExpiryHours: 'hold expiry',
  approversGroup: 'approvers group',
  fourEyes: 'four-eyes',
  notifyApprovers: 'notifications',
  snapshotRetentionDays: 'snapshot retention',
  reviewBoard: 'review board',
  boardModel: 'review-board model',
  boardTokenBudget: 'token budget',
};

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="ck-sheet ck-stack" aria-labelledby={id}>
      <div className="ck-section-head">
        <h2 className="ck-heading" id={id}>
          {title}
        </h2>
        {note !== undefined && <span className="ck-muted ck-small">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Choice<T extends string>({ legend, name, value, onChange, options }: { legend: string; name: string; value: T; onChange: (next: T) => void; options: ReadonlyArray<{ value: T; title: string; text: string }> }) {
  return (
    <fieldset className="choices">
      <legend className="ck-label">{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="ck-choice">
          <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} />
          <span>
            <strong>{option.title}</strong>
            <span className="ck-small ck-muted"> {option.text}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Number_({ label, hint, value, onChange, min, max }: { label: string; hint: string; value: string; onChange: (next: string) => void; min: number; max: number }) {
  const id = useId();
  return (
    <div className="ck-field">
      <label className="ck-label" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="ck-input short num" type="number" min={min} max={max} step={1} value={value} onChange={(event) => onChange(event.target.value)} />
      <span className="ck-hint">{hint}</span>
    </div>
  );
}

const usd = (amount: number | null): string => (amount === null ? 'Unknown' : amount < 0.01 && amount > 0 ? 'Under $0.01' : `$${amount.toFixed(2)}`);

function Spend({ spend }: { spend: SettingsView['spend'] }) {
  if (spend.briefs === 0) return <p className="ck-muted">No model has been called yet, so nothing has been spent.</p>;
  return (
    <div className="ck-stack sm">
      <p>
        <strong className="ck-num">{usd(spend.usd)}</strong> <span className="ck-muted">across {plural(spend.briefs, 'review')}, at today{'\u{2019}'}s prices.</span>
      </p>
      <div className="ck-sheet flush">
        <Table caption="Review board spend by model" head={[{ label: 'Model' }, { label: 'Reviews', numeric: true }, { label: 'Input tokens', numeric: true }, { label: 'Output tokens', numeric: true }, { label: 'Cost', numeric: true }]}>
          {spend.byModel.map((row) => (
            <tr key={row.model}>
              <td className="ck-mono">{row.model}</td>
              <td className="num">{row.briefs}</td>
              <td className="num">{row.inputTokens.toLocaleString()}</td>
              <td className="num">{row.outputTokens.toLocaleString()}</td>
              <td className="num">{row.usd === null ? 'No price listed' : usd(row.usd)}</td>
            </tr>
          ))}
        </Table>
      </div>
    </div>
  );
}

function SettingsForm({ data }: { data: SettingsView }) {
  const client = useQueryClient();
  const ids = useId();
  const [form, setForm] = useState<Form>(() => toForm(data.settings));
  const set = <K extends keyof Form>(key: K, value: Form[K]): void => setForm((current) => ({ ...current, [key]: value }));
  const blocked = problem(form);
  const patch = blocked === null ? patchOf(form, data.settings) : {};
  const changed = Object.keys(patch) as Array<keyof EditableSettings>;
  const save = useMutation({
    mutationFn: () => api.saveSettings(patch),
    onSuccess: async (result) => {
      if (result.ok) setForm(toForm(result.settings));
      await Promise.all([client.invalidateQueries({ queryKey: SETTINGS }), client.invalidateQueries({ queryKey: ['me'] }), client.invalidateQueries({ queryKey: ['home'] })]);
    },
  });
  // A stored model that Forge no longer lists stays selectable, so opening this page never changes it.
  const models = data.models.some((model) => model.model === form.boardModel) ? data.models : [{ model: form.boardModel, status: 'not listed', inputCredits: 0, outputCredits: 0 }, ...data.models];
  const groups = form.approversGroup === ADMINS_ONLY || data.groups.includes(form.approversGroup) ? data.groups : [form.approversGroup, ...data.groups];

  return (
    <>
      <Section title="Enforcement">
        <Choice
          legend="Mode"
          name={`${ids}-mode`}
          value={form.mode}
          onChange={(mode) => set('mode', mode)}
          options={[
            { value: 'enforce', title: 'Enforce', text: 'Held changes wait for approval. Refused changes are not made.' },
            { value: 'monitor', title: 'Monitor', text: 'Every verdict is recorded, but nothing is held or refused: each permitted change is made.' },
          ]}
        />
        <Choice
          legend="Default effect, for a call no rule matches"
          name={`${ids}-default`}
          value={form.defaultEffect}
          onChange={(effect) => set('defaultEffect', effect)}
          options={[
            { value: 'hold', title: 'Hold', text: 'Wait for a human. The strictest choice that still lets work through.' },
            { value: 'allow', title: 'Allow', text: 'Make the change at once.' },
            { value: 'refuse', title: 'Refuse', text: 'Do not make the change.' },
          ]}
        />
      </Section>

      <Section title="Approvals">
        <div className="ck-field">
          <label className="ck-label" htmlFor={`${ids}-group`}>
            Approvers group
          </label>
          <select id={`${ids}-group`} className="ck-select" value={form.approversGroup} onChange={(event) => set('approversGroup', event.target.value)}>
            <option value={ADMINS_ONLY}>Jira admins only</option>
            {groups.map((group) => (
              <option key={group} value={group}>
                {group}
              </option>
            ))}
          </select>
          <span className="ck-hint">Members can approve, reject and revert, and see the whole ledger. Jira admins always can.</span>
        </div>
        <Number_ label="Hold expiry, hours" hint="A held change nobody decides in this time is closed. It is never executed." value={form.holdExpiryHours} onChange={(value) => set('holdExpiryHours', value)} min={1} max={720} />
        <div className="ck-stack sm">
          <Check checked={form.fourEyes} onChange={(on) => set('fourEyes', on)}>
            Four eyes: nobody approves their own request
          </Check>
          <Check checked={form.notifyApprovers} onChange={(on) => set('notifyApprovers', on)}>
            Email the approvers group, through Jira, when a change is held
          </Check>
        </div>
      </Section>

      <Section title="Retention">
        <Number_
          label="Snapshot retention, days"
          hint="How long the before and after of a change are kept, which is how long it can be reverted. Ledger entries are kept for good."
          value={form.snapshotRetentionDays}
          onChange={(value) => set('snapshotRetentionDays', value)}
          min={1}
          max={365}
        />
      </Section>

      {data.boardAvailable && (
        <Section title="Review board" note="Advisory only">
          <p className="ck-muted measure">
            When on, each held change is read by AI models hosted on Forge, which write a brief for the approver. They have no tools and cannot approve, reject or change
            anything. Every token they use is billed to the app{'\u{2019}'}s developer account.
          </p>
          <Check checked={form.reviewBoard} onChange={(on) => set('reviewBoard', on)}>
            Send held changes to the review board
          </Check>
          <div className="ck-field">
            <label className="ck-label" htmlFor={`${ids}-model`}>
              Model
            </label>
            <select id={`${ids}-model`} className="ck-select" value={form.boardModel} onChange={(event) => set('boardModel', event.target.value)}>
              {models.map((model) => (
                <option key={model.model} value={model.model}>
                  {model.model}
                  {model.status === 'not listed' ? ' (not listed by Forge now)' : ` (${model.inputCredits} in, ${model.outputCredits} out, credits per million tokens)`}
                </option>
              ))}
            </select>
            {data.models.length === 0 && <span className="ck-hint">The list of models could not be read just now, so the model cannot be changed.</span>}
          </div>
          <Number_ label="Token budget per review" hint="Input and output together. With a budget of 0 no model is ever called." value={form.boardTokenBudget} onChange={(value) => set('boardTokenBudget', value)} min={0} max={200_000} />
          <div className="ck-stack sm">
            <div className="ck-label">LLM spend to date</div>
            <Spend spend={data.spend} />
          </div>
        </Section>
      )}

      {save.data !== undefined && !save.data.ok && (
        <Notice tone="refused" icon="alert">
          {save.data.reason}
        </Notice>
      )}
      {save.isError && (
        <Notice tone="refused" icon="alert">
          The change did not reach Clearance, so it may not have been stored. Reload to see what is stored.
        </Notice>
      )}
      {save.data?.ok === true && changed.length === 0 && (
        <Notice tone="cleared" icon="check">
          {save.data.code === 'SAVED' ? `Saved: ${save.data.changed.map((key) => WORDS[key as keyof EditableSettings] ?? key).join(', ')}. The change is in the ledger.` : 'Nothing had changed, so nothing was recorded.'}
        </Notice>
      )}
      <div className="ck-row">
        <Button variant="primary" disabled={blocked !== null || changed.length === 0 || save.isPending} onClick={() => save.mutate()}>
          <Icon name="check" /> {save.isPending ? 'Saving\u{2026}' : 'Save settings'}
        </Button>
        {changed.length > 0 && (
          <Button variant="quiet" disabled={save.isPending} onClick={() => setForm(toForm(data.settings))}>
            Discard changes
          </Button>
        )}
        <span className="ck-small ck-muted" role="status">
          {blocked ?? (changed.length === 0 ? 'No unsaved changes.' : `Unsaved: ${changed.map((key) => WORDS[key]).join(', ')}.`)}
        </span>
      </div>
    </>
  );
}

/* ---------- Connect ---------- */

/** The app id is the first UUID in the extension's local id, which the host supplies. */
const appIdOf = (localId: string | undefined): string | null => /extension\/([0-9a-f]{8}-[0-9a-f-]{27})\//.exec(localId ?? '')?.[1] ?? null;

function Copyable({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const copy = (): void => {
    navigator.clipboard.writeText(text).then(
      () => setCopied('yes'),
      () => setCopied('no'),
    );
  };
  return (
    <div className="ck-stack sm">
      <code className="ck-code">{text}</code>
      <div className="ck-row">
        <Button onClick={copy} aria-label={`Copy ${label}`}>
          <Icon name="copy" /> Copy
        </Button>
        <span className="ck-small ck-muted" role="status">
          {copied === 'yes' ? 'Copied.' : copied === 'no' ? 'Copying was blocked. Select the text and copy it by hand.' : ''}
        </span>
      </div>
    </div>
  );
}

function Connect() {
  const context = useQuery({ queryKey: ['context'], queryFn: () => view.getContext(), staleTime: Infinity });
  const appId = appIdOf(context.data?.localId);
  return (
    <Section title="Connect" note="AI clients and Rovo agents">
      <div className="ck-stack sm">
        <h3 className="ck-label">MCP endpoint for this app</h3>
        {appId === null ? <p className="ck-muted">The app id could not be read from this page. It is the id in manifest.yml, placed after https://mcp.atlassian.com/forge/</p> : <Copyable text={`https://mcp.atlassian.com/forge/${appId}`} label="the MCP endpoint" />}
        <p className="ck-small ck-muted measure">Add it to an MCP client as a remote server. The client signs in with Atlassian, and every call then runs as the person who signed in, with their Jira permissions.</p>
      </div>

      <div className="ck-stack sm">
        <h3 className="ck-label">Let outside AI clients use the tools</h3>
        <p className="ck-small ck-muted measure">Tools are closed to clients outside Atlassian until an admin opens them. It is one switch for the whole app.</p>
        <ol className="ck-steps">
          <li>Open Atlassian Administration (admin.atlassian.com) and choose your organisation.</li>
          <li>Go to Apps, then Sites, and pick this site.</li>
          <li>Open Connected apps and choose View app details for Clearance.</li>
          <li>On the Details tab, under Tools, find {'\u{201C}'}Expose tools to MCP-compatible apps{'\u{201D}'} and choose Enable tools.</li>
        </ol>
      </div>

      <div className="ck-stack sm">
        <h3 className="ck-label">What can go around Clearance</h3>
        <p className="measure">Clearance governs the calls that come through its own tools, and nothing else. Two other ways for AI to write to Jira, and what an admin can do about each:</p>
        <ul className="ck-stack sm">
          <li className="measure">
            <strong>Atlassian{'\u{2019}'}s own MCP server</strong>, which outside AI clients use. An organisation admin can block its write tools: Atlassian Administration, Connectors,
            Atlassian MCP server, Permissions, Write, Block all toolsets, Save changes. Reading still works, and Clearance{'\u{2019}'}s tools are not affected.
          </li>
          <li className="measure">
            <strong>The assistant built into Rovo chat.</strong> That setting does not reach it, and we know of no admin setting that does. It can still write to Jira when a person
            accepts its suggestion, within that person{'\u{2019}'}s permissions, and Clearance does not see it. Ask people to use Clearance Operator for changes.
          </li>
        </ul>
      </div>

      <div className="ck-stack sm">
        <h3 className="ck-label">Add the tools to a Rovo Studio agent</h3>
        <ol className="ck-steps">
          <li>Open the agent in Rovo Studio and go to Tools.</li>
          <li>Choose Add tools, then Connected apps.</li>
          <li>Pick Clearance and add the tools the agent should have.</li>
          <li>Remove the agent{'\u{2019}'}s other Jira write tools, so every change goes through Clearance.</li>
        </ol>
      </div>

      <div className="ck-stack sm">
        <h3 className="ck-label">The two agents that come with the app</h3>
        <p className="measure">
          <strong>Clearance Operator</strong> makes changes to issues, and only through Clearance. <strong>Clearance Auditor</strong> answers questions from the ledger, such as
          what agents changed in a project this week, and can check the chain. It changes nothing. Pick either one from the agent list in Rovo chat.
        </p>
        <p className="ck-small ck-muted">
          No AI client to hand? The{' '}
          <Link to="/bench" className="ck-link">
            test bench
          </Link>{' '}
          sends the same calls.
        </p>
      </div>
    </Section>
  );
}

export function Settings() {
  const settings = useQuery({ queryKey: SETTINGS, queryFn: api.getSettings });
  return (
    <div className="ck-stack lg">
      <header className="ck-stack sm">
        <h1 className="ck-title">Settings</h1>
        <p className="ck-muted measure">How Clearance behaves on this site. Each change is recorded in the ledger with who made it.</p>
      </header>
      <Loaded query={settings} loading="Loading the settings">
        {(data) => (
          <>
            <SettingsForm data={data} />
            <Connect />
          </>
        )}
      </Loaded>
    </div>
  );
}
