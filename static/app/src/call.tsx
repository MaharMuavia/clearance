import { useId } from 'react';
import { Icon, Notice, Stamp, decisionVerdict, toolName } from '../../ui-kit/src';
import { TOOLS } from './api';
import type { DryRun, Tool, ToolCallDraft } from './api';
import { Link } from './router';

/**
 * Composing a tool call by hand, and reading what a dry run said about it. Used by the test
 * bench and by "test this rule" in the rule editor.
 */

interface Input {
  key: string;
  label: string;
  kind: 'text' | 'area' | 'select';
  options?: readonly string[];
  hint?: string;
  placeholder?: string;
}

const ISSUE: Input = { key: 'issueKey', label: 'Issue key', kind: 'text', placeholder: 'PROJ-123' };
export const UPDATE_FIELDS = ['summary', 'description', 'priority', 'dueDate', 'assignee'] as const;

const INPUTS: Record<Tool, readonly Input[]> = {
  'add-comment': [ISSUE, { key: 'body', label: 'Comment text', kind: 'area' }],
  'add-label': [ISSUE, { key: 'label', label: 'Label', kind: 'text', hint: 'One word, no spaces.' }],
  'update-field': [
    ISSUE,
    { key: 'field', label: 'Field', kind: 'select', options: UPDATE_FIELDS },
    { key: 'value', label: 'New value', kind: 'area', hint: 'dueDate: YYYY-MM-DD or none. assignee: an account id or unassigned. priority: its name.' },
  ],
  'transition-issue': [ISSUE, { key: 'targetStatus', label: 'Target status', kind: 'text', placeholder: 'Done' }],
  'create-issue': [
    { key: 'projectKey', label: 'Project key', kind: 'text', placeholder: 'PROJ' },
    { key: 'issueType', label: 'Issue type', kind: 'text', placeholder: 'Task' },
    { key: 'summary', label: 'Summary', kind: 'text' },
    { key: 'description', label: 'Description (optional)', kind: 'area' },
  ],
};

export const emptyCall = (tool: Tool = 'add-comment'): ToolCallDraft => ({ tool, inputs: tool === 'update-field' ? { field: 'summary' } : {} });

/** Only the inputs this tool takes, so a value typed for another tool is never sent. */
export function cleanCall(draft: ToolCallDraft): ToolCallDraft {
  const inputs: Record<string, string> = {};
  for (const input of INPUTS[draft.tool]) {
    const value = draft.inputs[input.key];
    if (value !== undefined && (value !== '' || !input.label.includes('optional'))) inputs[input.key] = value;
  }
  return { tool: draft.tool, inputs };
}

/** True when every required input has something in it. The server does the real validation. */
export const callReady = (draft: ToolCallDraft): boolean =>
  INPUTS[draft.tool].every((input) => input.label.includes('optional') || (draft.inputs[input.key] ?? '').trim() !== '');

export function CallComposer({ value, onChange }: { value: ToolCallDraft; onChange: (next: ToolCallDraft) => void }) {
  const id = useId();
  const set = (key: string, text: string): void => onChange({ ...value, inputs: { ...value.inputs, [key]: text } });
  return (
    <div className="ck-stack">
      <div className="ck-field">
        <label className="ck-label" htmlFor={`${id}-tool`}>
          Tool
        </label>
        <select id={`${id}-tool`} className="ck-select" value={value.tool} onChange={(event) => onChange({ ...emptyCall(event.target.value as Tool), inputs: { ...emptyCall(event.target.value as Tool).inputs, ...keep(value) } })}>
          {TOOLS.map((tool) => (
            <option key={tool} value={tool}>
              {toolName(tool)}
            </option>
          ))}
        </select>
      </div>
      {INPUTS[value.tool].map((input) => {
        const field = `${id}-${input.key}`;
        const current = value.inputs[input.key] ?? '';
        return (
          <div className="ck-field" key={input.key}>
            <label className="ck-label" htmlFor={field}>
              {input.label}
            </label>
            {input.kind === 'select' ? (
              <select id={field} className="ck-select" value={current} onChange={(event) => set(input.key, event.target.value)}>
                {(input.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            ) : input.kind === 'area' ? (
              <textarea id={field} className="ck-textarea" value={current} onChange={(event) => set(input.key, event.target.value)} />
            ) : (
              <input id={field} className="ck-input" type="text" autoComplete="off" spellCheck={false} placeholder={input.placeholder} value={current} onChange={(event) => set(input.key, event.target.value)} />
            )}
            {input.hint !== undefined && <span className="ck-hint">{input.hint}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** The issue key survives a change of tool; nothing else does. */
const keep = (draft: ToolCallDraft): Record<string, string> => (draft.inputs.issueKey === undefined ? {} : { issueKey: draft.inputs.issueKey });

const FIELD_WORDS: Record<string, string> = {
  tools: 'the tool',
  projects: 'the project',
  issueTypes: 'the issue type',
  actorGroups: 'the caller\u{2019}s groups',
  targetStatuses: 'the target status',
  targetStatusCategories: 'the target status category',
  fields: 'the field',
  signals: 'the signals',
};

export const failedOn = (field: string): string => FIELD_WORDS[field] ?? field;

const VERDICT_WORD: Record<string, string> = { cleared: 'Cleared', held: 'Held', refused: 'Refused' };

/** What a dry run found: the verdict, why, the signals with their text, and the rules in order. */
export function DryRunResult({ result, draftId }: { result: DryRun; draftId?: string | undefined }) {
  return (
    <div className="ck-stack">
      <div className="ck-row between top">
        <div className="ck-stack sm">
          <div className="ck-label">Dry run: nothing was written or recorded</div>
          <p>
            <strong>{result.reason}</strong>
          </p>
          <p className="ck-muted ck-small">
            {result.decidedBy === 'permission'
              ? 'Jira would not allow this for you, so no rule was asked.'
              : result.rule === null
                ? 'No rule matched. The default effect applied.'
                : `Decided by the rule \u{201C}${result.rule}\u{201D}.`}
            {result.rateCapped && ' The rule\u{2019}s rate cap is used up, so the call would be held.'}
            {result.target.issueKey !== null && (
              <>
                {' '}
                Target <span className="ck-mono">{result.target.issueKey}</span>
                {result.target.issueType !== null && `, ${result.target.issueType}`}.
              </>
            )}
          </p>
        </div>
        <Stamp verdict={decisionVerdict(result.decision)} enforced={result.enforced}>
          {VERDICT_WORD[result.decision] ?? result.decision}
        </Stamp>
      </div>

      {result.existingRequestId !== null && (
        <Notice icon="info">
          You already have this exact change waiting for approval. A live run would return{' '}
          <Link to={`/approvals/${result.existingRequestId}`} className="ck-link">
            that request
          </Link>{' '}
          and not make a second one.
        </Notice>
      )}

      <div className="ck-stack sm">
        <div className="ck-label">Signals</div>
        {result.hits.length === 0 ? (
          <p className="ck-muted">No detector fired.</p>
        ) : (
          <ul className="ck-sheet flush ck-signals">
            {result.hits.map((hit, index) => (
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
      </div>

      {result.decidedBy === 'policy' && (
        <div className="ck-stack sm">
          <div className="ck-label">Rules, in order</div>
          <ol className="ck-sheet flush ck-trace">
            {result.trace.map((step, index) => (
              <li key={step.ruleId} className={[step.outcome === 'match' ? 'match' : '', step.ruleId === draftId ? 'draft' : ''].filter(Boolean).join(' ') || undefined}>
                <span className="ck-mono">{String(index + 1).padStart(2, '0')}</span>
                <span>
                  {step.ruleName}
                  {step.ruleId === draftId && <span className="ck-muted"> (this draft)</span>}
                </span>
                <span>
                  {step.outcome === 'match' ? (
                    <>
                      <Icon name="check" /> Matched
                    </>
                  ) : step.outcome === 'disabled' ? (
                    'Disabled'
                  ) : (
                    `No match on ${failedOn(step.failedOn)}`
                  )}
                </span>
              </li>
            ))}
            {result.rule === null && (
              <li className="match">
                <span className="ck-mono">{'\u{2014}'}</span>
                <span>Default effect</span>
                <span>Applied</span>
              </li>
            )}
          </ol>
        </div>
      )}
    </div>
  );
}
