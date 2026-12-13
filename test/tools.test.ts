import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/domain/ledger/canonical';
import { sha256Hex } from '../src/domain/ledger/chain';
import {
  REVERSIBLE,
  WRITE_TOOLS,
  parseToolCall,
  payloadHash,
  payloadText,
  policyField,
  projectOf,
  requiredPermissions,
} from '../src/domain/tools/catalog';
import type { ToolCall, WriteTool } from '../src/domain/tools/catalog';

const parse = (tool: WriteTool, payload: unknown): ToolCall => {
  const parsed = parseToolCall(tool, payload);
  if (!parsed.ok) throw new Error(`expected a valid call: ${parsed.error}`);
  return parsed.call;
};
const errorOf = (tool: WriteTool, payload: unknown): string => {
  const parsed = parseToolCall(tool, payload);
  if (parsed.ok) throw new Error('expected an invalid call');
  return parsed.error;
};

describe('parseToolCall', () => {
  it('normalises an add-comment call and keeps the body exactly as given', () => {
    const parsed = parseToolCall('add-comment', { issueKey: ' proj-12 ', body: '  two\nlines ', agentLabel: ' Release bot ' });
    expect(parsed).toEqual({
      ok: true,
      call: { tool: 'add-comment', inputs: { issueKey: 'PROJ-12', body: '  two\nlines ' } },
      agentLabel: 'Release bot',
    });
  });

  it('treats a missing or blank agent label as none', () => {
    expect(parseToolCall('add-comment', { issueKey: 'AB-1', body: 'x' })).toMatchObject({ agentLabel: null });
    expect(parseToolCall('add-comment', { issueKey: 'AB-1', body: 'x', agentLabel: '  ' })).toMatchObject({ agentLabel: null });
  });

  it('ignores inputs it does not know, including the platform context', () => {
    const call = parse('add-label', { issueKey: 'AB-1', label: 'triaged', context: { accountId: 'spoof' }, extra: 1 });
    expect(call).toEqual({ tool: 'add-label', inputs: { issueKey: 'AB-1', label: 'triaged' } });
  });

  it.each([
    ['add-comment', { issueKey: 'nope', body: 'x' }, 'issueKey'],
    ['add-comment', { issueKey: 'AB-1', body: '   ' }, 'body'],
    ['add-comment', { issueKey: 'AB-1', body: 'x'.repeat(30_001) }, 'body'],
    ['add-comment', { issueKey: 'AB-1', body: 'x', agentLabel: 'y'.repeat(81) }, 'agentLabel'],
    ['add-label', { issueKey: 'AB-1', label: 'two words' }, 'label'],
    ['add-label', { issueKey: 'AB-1', label: '' }, 'label'],
    ['transition-issue', { issueKey: 'AB-1', targetStatus: '' }, 'targetStatus'],
    ['create-issue', { projectKey: 'a b', issueType: 'Task', summary: 's' }, 'projectKey'],
    ['create-issue', { projectKey: 'PROJ', issueType: '', summary: 's' }, 'issueType'],
    ['create-issue', { projectKey: 'PROJ', issueType: 'Task', summary: ' ' }, 'summary'],
    ['update-field', { issueKey: 'AB-1', field: 'reporter', value: 'x' }, 'field'],
  ] as const)('rejects %s %j', (tool, payload, field) => {
    expect(errorOf(tool, payload)).toContain(field);
  });

  it('rejects a payload that is not an object', () => {
    for (const payload of [null, undefined, 'text', 7, []]) {
      expect(parseToolCall('add-comment', payload).ok).toBe(false);
    }
  });

  it('normalises labels, statuses, project keys and issue types', () => {
    expect(parse('add-label', { issueKey: 'ab-1', label: ' needs-review ' }).inputs).toEqual({ issueKey: 'AB-1', label: 'needs-review' });
    expect(parse('transition-issue', { issueKey: 'ab-1', targetStatus: ' In Progress ' }).inputs).toEqual({
      issueKey: 'AB-1',
      targetStatus: 'In Progress',
    });
    expect(parse('create-issue', { projectKey: ' ops ', issueType: ' Bug ', summary: ' Crash on save ' }).inputs).toEqual({
      projectKey: 'OPS',
      issueType: 'Bug',
      summary: 'Crash on save',
      description: '',
    });
  });

  describe('update-field', () => {
    const update = (field: string, value: string) => {
      const call = parse('update-field', { issueKey: 'AB-1', field, value });
      if (call.tool !== 'update-field') throw new Error('expected an update-field call');
      return call.inputs;
    };

    it('accepts each supported field, whatever the case of its name', () => {
      expect(update('Summary', ' New title ')).toEqual({ issueKey: 'AB-1', field: 'summary', value: 'New title' });
      expect(update('description', ' keep\nspacing ')).toEqual({ issueKey: 'AB-1', field: 'description', value: ' keep\nspacing ' });
      expect(update('PRIORITY', ' High ')).toEqual({ issueKey: 'AB-1', field: 'priority', value: 'High' });
      expect(update('duedate', '2026-12-31')).toEqual({ issueKey: 'AB-1', field: 'dueDate', value: '2026-12-31' });
      expect(update('assignee', ' 5b10ac8d82e05b22cc7d4ef5 ')).toEqual({ issueKey: 'AB-1', field: 'assignee', value: '5b10ac8d82e05b22cc7d4ef5' });
    });

    it('has one spelling for "clear the field"', () => {
      expect(update('assignee', 'Unassigned').value).toBe('');
      expect(update('assignee', '').value).toBe('');
      expect(update('dueDate', ' none ').value).toBe('');
      expect(update('description', '').value).toBe('');
    });

    it.each([
      ['summary', ''],
      ['summary', 'two\nlines'],
      ['summary', 'x'.repeat(256)],
      ['description', 'x'.repeat(32_001)],
      ['priority', ''],
      ['dueDate', '31/12/2026'],
      ['dueDate', '2026-02-31'],
      ['assignee', 'Sam Smith'],
      ['assignee', 'sam@example.com'],
    ])('rejects %s = %j', (field, value) => {
      expect(errorOf('update-field', { issueKey: 'AB-1', field, value })).toContain('value');
    });
  });
});

describe('payloadHash', () => {
  it('is sha256 of the canonical {tool, inputs}', () => {
    const call = parse('add-comment', { issueKey: 'AB-1', body: 'hello' });
    expect(payloadHash(call)).toBe(sha256Hex(canonicalJson({ tool: 'add-comment', inputs: { issueKey: 'AB-1', body: 'hello' } })));
  });

  it('is the same for inputs that normalise to the same call, and ignores the agent label', () => {
    const one = parse('add-comment', { issueKey: 'ab-1', body: 'hello', agentLabel: 'bot one' });
    const two = parse('add-comment', { body: 'hello', issueKey: ' AB-1 ', agentLabel: 'bot two' });
    expect(payloadHash(one)).toBe(payloadHash(two));
  });

  it('changes with the tool, the target and the content', () => {
    const base = payloadHash(parse('add-comment', { issueKey: 'AB-1', body: 'hello' }));
    expect(payloadHash(parse('add-comment', { issueKey: 'AB-2', body: 'hello' }))).not.toBe(base);
    expect(payloadHash(parse('add-comment', { issueKey: 'AB-1', body: 'hello ' }))).not.toBe(base);
    expect(payloadHash(parse('add-label', { issueKey: 'AB-1', label: 'hello' }))).not.toBe(base);
  });

  it('survives a round trip through stored inputs', () => {
    for (const call of [
      parse('add-comment', { issueKey: 'AB-1', body: ' x ' }),
      parse('update-field', { issueKey: 'AB-1', field: 'DueDate', value: 'none' }),
      parse('create-issue', { projectKey: 'ops', issueType: 'Bug', summary: 's', description: 'd' }),
    ]) {
      const restored = parse(call.tool, JSON.parse(JSON.stringify(call.inputs)));
      expect(restored).toEqual(call);
      expect(payloadHash(restored)).toBe(payloadHash(call));
    }
  });
});

describe('what the detectors and the policy see', () => {
  it('scans the text an agent is trying to write', () => {
    expect(payloadText(parse('add-comment', { issueKey: 'AB-1', body: 'the body' }))).toEqual({ text: 'the body', descriptionOverwrite: false });
    expect(payloadText(parse('add-label', { issueKey: 'AB-1', label: 'tag' })).text).toBe('tag');
    expect(payloadText(parse('transition-issue', { issueKey: 'AB-1', targetStatus: 'Done' })).text).toBe('');
    expect(payloadText(parse('create-issue', { projectKey: 'OPS', issueType: 'Bug', summary: 'Title', description: 'Body' })).text).toBe(
      'Title\nBody',
    );
  });

  it('marks only a description update as a description overwrite', () => {
    expect(payloadText(parse('update-field', { issueKey: 'AB-1', field: 'description', value: 'new' }))).toEqual({
      text: 'new',
      descriptionOverwrite: true,
    });
    expect(payloadText(parse('update-field', { issueKey: 'AB-1', field: 'summary', value: 'new' })).descriptionOverwrite).toBe(false);
    expect(
      payloadText(parse('create-issue', { projectKey: 'OPS', issueType: 'Bug', summary: 's', description: 'd' })).descriptionOverwrite,
    ).toBe(false);
  });

  it('exposes the field being changed to the policy', () => {
    expect(policyField(parse('update-field', { issueKey: 'AB-1', field: 'assignee', value: '' }))).toBe('assignee');
    expect(policyField(parse('add-comment', { issueKey: 'AB-1', body: 'x' }))).toBeNull();
  });

  it('derives the project from the issue key or the project key', () => {
    expect(projectOf(parse('add-comment', { issueKey: 'CLSD-6', body: 'x' }))).toBe('CLSD');
    expect(projectOf(parse('create-issue', { projectKey: 'ops', issueType: 'Bug', summary: 's' }))).toBe('OPS');
  });

  it.each([
    [{ tool: 'add-comment', payload: { issueKey: 'AB-1', body: 'x' } }, ['ADD_COMMENTS']],
    [{ tool: 'add-label', payload: { issueKey: 'AB-1', label: 'x' } }, ['EDIT_ISSUES']],
    [{ tool: 'update-field', payload: { issueKey: 'AB-1', field: 'summary', value: 'x' } }, ['EDIT_ISSUES']],
    [{ tool: 'update-field', payload: { issueKey: 'AB-1', field: 'dueDate', value: '' } }, ['EDIT_ISSUES', 'SCHEDULE_ISSUES']],
    [{ tool: 'update-field', payload: { issueKey: 'AB-1', field: 'assignee', value: '' } }, ['ASSIGN_ISSUES']],
    [{ tool: 'transition-issue', payload: { issueKey: 'AB-1', targetStatus: 'Done' } }, ['TRANSITION_ISSUES']],
    [{ tool: 'create-issue', payload: { projectKey: 'AB', issueType: 'Bug', summary: 's' } }, ['CREATE_ISSUES']],
  ] as const)('names the Jira permissions %j needs', ({ tool, payload }, permissions) => {
    expect(requiredPermissions(parse(tool, payload))).toEqual(permissions);
  });

  it('says which tools can be reverted', () => {
    expect(REVERSIBLE).toEqual({
      'add-comment': true,
      'add-label': true,
      'update-field': true,
      'transition-issue': false,
      'create-issue': false,
    });
    expect([...WRITE_TOOLS]).toEqual(Object.keys(REVERSIBLE));
  });
});
