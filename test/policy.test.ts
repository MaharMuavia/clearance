import { describe, expect, it } from 'vitest';
import { defaultRules } from '../src/domain/policy/defaults';
import { applyRateCap, evaluatePolicy, rateWindowStart } from '../src/domain/policy/evaluate';
import type { PolicyCall } from '../src/domain/policy/evaluate';
import { parseRule } from '../src/domain/policy/model';
import type { Rule } from '../src/domain/policy/model';

let nextId = 0;
const rule = (overrides: Partial<Omit<Rule, 'match'>> & { match?: Partial<Rule['match']> } = {}): Rule => {
  nextId += 1;
  const { match, ...rest } = overrides;
  return {
    id: `rule-${nextId}`,
    name: `Rule ${nextId}`,
    enabled: true,
    priority: 100,
    effect: 'allow',
    reason: 'because',
    rateCap: null,
    ...rest,
    match: {
      tools: ['*'],
      projects: ['*'],
      issueTypes: ['*'],
      actorGroups: ['*'],
      targetStatuses: [],
      targetStatusCategories: [],
      fields: [],
      signals: [],
      ...match,
    },
  };
};

const call = (overrides: Partial<PolicyCall> = {}): PolicyCall => ({
  tool: 'add-comment',
  project: 'PROJ',
  issueType: 'Task',
  actorGroups: ['jira-software-users'],
  targetStatus: null,
  targetStatusCategory: null,
  field: null,
  signals: [],
  ...overrides,
});

describe('evaluatePolicy: precedence', () => {
  it('uses the lowest priority number first, not the order of the list', () => {
    const late = rule({ priority: 50, effect: 'allow' });
    const early = rule({ priority: 10, effect: 'refuse', reason: 'early wins' });
    const result = evaluatePolicy([late, early], call(), 'hold');
    expect(result).toMatchObject({ effect: 'refuse', decision: 'refused', ruleId: early.id, reason: 'early wins' });
  });

  it('breaks priority ties by rule id so the outcome is deterministic', () => {
    const b = rule({ id: 'b', priority: 10, effect: 'hold' });
    const a = rule({ id: 'a', priority: 10, effect: 'allow' });
    expect(evaluatePolicy([b, a], call(), 'refuse').ruleId).toBe('a');
    expect(evaluatePolicy([a, b], call(), 'refuse').ruleId).toBe('a');
  });

  it('stops at the first match', () => {
    const first = rule({ priority: 1, effect: 'hold' });
    const second = rule({ priority: 2, effect: 'refuse' });
    const result = evaluatePolicy([first, second], call(), 'allow');
    expect(result.ruleId).toBe(first.id);
    expect(result.trace.map((step) => step.ruleId)).toEqual([first.id]);
  });

  it('skips disabled rules', () => {
    const off = rule({ priority: 1, enabled: false, effect: 'refuse' });
    const on = rule({ priority: 2, effect: 'allow' });
    const result = evaluatePolicy([off, on], call(), 'hold');
    expect(result.ruleId).toBe(on.id);
    expect(result.trace[0]).toMatchObject({ ruleId: off.id, outcome: 'disabled' });
  });
});

describe('evaluatePolicy: default effect', () => {
  it.each([
    ['allow', 'cleared'],
    ['hold', 'held'],
    ['refuse', 'refused'],
  ] as const)('falls back to the site default %s when nothing matches', (effect, decision) => {
    const other = rule({ match: { tools: ['create-issue'] } });
    const result = evaluatePolicy([other], call(), effect);
    expect(result).toMatchObject({ effect, decision, ruleId: null, ruleName: null, rateCap: null });
    expect(result.reason).toMatch(/default/i);
  });

  it('falls back to the default with no rules at all', () => {
    expect(evaluatePolicy([], call(), 'hold')).toMatchObject({ decision: 'held', ruleId: null, trace: [] });
  });
});

describe('evaluatePolicy: matching', () => {
  it('treats "*" and an empty list as "any value"', () => {
    expect(evaluatePolicy([rule({ match: { tools: ['*'], fields: [] } })], call(), 'hold').ruleId).not.toBeNull();
    expect(evaluatePolicy([rule({ match: { tools: [], projects: [] } })], call(), 'hold').ruleId).not.toBeNull();
  });

  it('matches a listed value and reports which field failed otherwise', () => {
    const r = rule({ match: { tools: ['transition-issue'] } });
    expect(evaluatePolicy([r], call({ tool: 'transition-issue' }), 'hold').ruleId).toBe(r.id);
    const miss = evaluatePolicy([r], call({ tool: 'add-comment' }), 'hold');
    expect(miss.ruleId).toBeNull();
    expect(miss.trace[0]).toEqual({ ruleId: r.id, ruleName: r.name, outcome: 'no-match', failedOn: 'tools' });
  });

  const constraints: Array<[string, Partial<Rule['match']>, Partial<PolicyCall>, Partial<PolicyCall>]> = [
    ['projects', { projects: ['OPS'] }, { project: 'OPS' }, { project: 'PROJ' }],
    ['issueTypes', { issueTypes: ['Bug'] }, { issueType: 'Bug' }, { issueType: 'Task' }],
    ['targetStatuses', { targetStatuses: ['Done'] }, { targetStatus: 'Done' }, { targetStatus: 'In Progress' }],
    [
      'targetStatusCategories',
      { targetStatusCategories: ['done'] },
      { targetStatusCategory: 'done' },
      { targetStatusCategory: 'indeterminate' },
    ],
    ['fields', { fields: ['assignee'] }, { field: 'assignee' }, { field: 'summary' }],
  ];
  it.each(constraints)('constrains on %s', (field, match, hit, miss) => {
    const r = rule({ match });
    expect(evaluatePolicy([r], call(hit), 'hold').ruleId).toBe(r.id);
    expect(evaluatePolicy([r], call(miss), 'hold').trace[0]).toMatchObject({ outcome: 'no-match', failedOn: field });
  });

  it('compares names without regard to case or surrounding spaces', () => {
    const r = rule({ match: { targetStatuses: [' done '], projects: ['proj'], issueTypes: ['BUG'] } });
    expect(evaluatePolicy([r], call({ targetStatus: 'Done', issueType: 'bug' }), 'hold').ruleId).toBe(r.id);
  });

  it('does not match a constrained field when the call has no value for it', () => {
    const r = rule({ match: { targetStatuses: ['Done'] } });
    expect(evaluatePolicy([r], call({ targetStatus: null }), 'hold').ruleId).toBeNull();
  });

  it('matches actor groups when the caller is in any listed group', () => {
    const r = rule({ match: { actorGroups: ['release-managers', 'admins'] } });
    expect(evaluatePolicy([r], call({ actorGroups: ['devs', 'Admins'] }), 'hold').ruleId).toBe(r.id);
    expect(evaluatePolicy([r], call({ actorGroups: ['devs'] }), 'hold').trace[0]).toMatchObject({
      failedOn: 'actorGroups',
    });
    expect(evaluatePolicy([r], call({ actorGroups: [] }), 'hold').ruleId).toBeNull();
  });

  it('matches signals when any listed signal is present, and ignores signals when the list is empty', () => {
    const r = rule({ match: { signals: ['payload.secret', 'payload.hidden-text'] } });
    expect(evaluatePolicy([r], call({ signals: ['payload.hidden-text'] }), 'hold').ruleId).toBe(r.id);
    expect(evaluatePolicy([r], call({ signals: ['target.hidden-text'] }), 'hold').trace[0]).toMatchObject({
      failedOn: 'signals',
    });
    expect(evaluatePolicy([r], call({ signals: [] }), 'hold').ruleId).toBeNull();
    const ignoring = rule({ match: { signals: [] } });
    expect(evaluatePolicy([ignoring], call({ signals: ['payload.secret'] }), 'hold').ruleId).toBe(ignoring.id);
  });

  it('requires every constrained field to match', () => {
    const r = rule({ match: { tools: ['update-field'], fields: ['description'], signals: ['payload.oversize'] } });
    const base = { tool: 'update-field', field: 'description', signals: ['payload.oversize'] as const };
    expect(evaluatePolicy([r], call({ ...base, signals: [...base.signals] }), 'hold').ruleId).toBe(r.id);
    expect(evaluatePolicy([r], call({ ...base, signals: [] }), 'hold').ruleId).toBeNull();
    expect(evaluatePolicy([r], call({ ...base, signals: [...base.signals], field: 'summary' }), 'hold').ruleId).toBeNull();
  });
});

describe('rate caps', () => {
  const capped = rule({ effect: 'allow', rateCap: { max: 20, windowMinutes: 60 } });

  it('carries the matched rule cap on the evaluation', () => {
    expect(evaluatePolicy([capped], call(), 'hold').rateCap).toEqual({ max: 20, windowMinutes: 60 });
  });

  it('leaves the decision alone below the cap', () => {
    const evaluation = evaluatePolicy([capped], call(), 'hold');
    expect(applyRateCap(evaluation, 19)).toMatchObject({ decision: 'cleared', rateCapped: false });
  });

  it('refuses at and above the cap, naming the cap', () => {
    const evaluation = evaluatePolicy([capped], call(), 'hold');
    for (const used of [20, 21, 500]) {
      const result = applyRateCap(evaluation, used);
      expect(result).toMatchObject({ effect: 'refuse', decision: 'refused', rateCapped: true, ruleId: capped.id });
      expect(result.reason).toContain('20');
      expect(result.reason).toContain('60');
    }
  });

  it('applies to held calls too', () => {
    const held = rule({ effect: 'hold', rateCap: { max: 1, windowMinutes: 5 } });
    expect(applyRateCap(evaluatePolicy([held], call(), 'allow'), 1)).toMatchObject({ decision: 'refused' });
  });

  it('does nothing when the rule has no cap or nothing matched', () => {
    expect(applyRateCap(evaluatePolicy([rule()], call(), 'hold'), 10_000)).toMatchObject({ rateCapped: false });
    expect(applyRateCap(evaluatePolicy([], call(), 'allow'), 10_000)).toMatchObject({
      decision: 'cleared',
      rateCapped: false,
    });
  });

  it('computes a sliding window start', () => {
    expect(rateWindowStart(10_000_000, 60)).toBe(10_000_000 - 3_600_000);
    expect(rateWindowStart(10_000_000, 1)).toBe(10_000_000 - 60_000);
  });
});

describe('parseRule', () => {
  const valid = rule();

  it('accepts a valid rule and fills match defaults', () => {
    const parsed = parseRule({ ...valid, match: { tools: ['add-comment'] } });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.rule.match).toEqual({
        tools: ['add-comment'],
        projects: ['*'],
        issueTypes: ['*'],
        actorGroups: ['*'],
        targetStatuses: [],
        targetStatusCategories: [],
        fields: [],
        signals: [],
      });
    }
  });

  it.each([
    ['an unknown effect', { effect: 'maybe' }],
    ['an unknown signal', { match: { ...valid.match, signals: ['payload.unknown'] } }],
    ['an empty name', { name: '' }],
    ['an empty reason', { reason: '' }],
    ['a negative priority', { priority: -1 }],
    ['a zero rate cap', { rateCap: { max: 0, windowMinutes: 60 } }],
    ['a non-integer window', { rateCap: { max: 5, windowMinutes: 1.5 } }],
  ])('rejects %s', (_name, patch) => {
    const parsed = parseRule({ ...valid, ...patch });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error.length).toBeGreaterThan(0);
  });
});

describe('seeded default rules', () => {
  let counter = 0;
  const rules = defaultRules(() => `seed-${(counter += 1)}`);
  const decide = (overrides: Partial<PolicyCall>) => evaluatePolicy(rules, call(overrides), 'hold');

  it('gives every rule a unique id and priority, and all are valid', () => {
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
    expect(new Set(rules.map((r) => r.priority)).size).toBe(rules.length);
    for (const r of rules) expect(parseRule(r).ok, r.name).toBe(true);
  });

  it.each([
    ['a clean comment', { tool: 'add-comment' }, 'cleared'],
    ['a clean label', { tool: 'add-label' }, 'cleared'],
    ['a comment carrying a secret', { tool: 'add-comment', signals: ['payload.secret'] }, 'refused'],
    ['a comment carrying hidden text', { tool: 'add-comment', signals: ['payload.hidden-text'] }, 'refused'],
    ['a comment planting an AI instruction', { tool: 'add-comment', signals: ['payload.ai-instruction'] }, 'refused'],
    ['a comment on an issue with hidden text', { tool: 'add-comment', signals: ['target.hidden-text'] }, 'held'],
    ['a label on an issue with an AI instruction', { tool: 'add-label', signals: ['target.ai-instruction'] }, 'held'],
    ['a comment on an issue with an encoded blob', { tool: 'add-comment', signals: ['target.encoded-blob'] }, 'held'],
    [
      'a tainted payload on a tainted target (payload wins)',
      { tool: 'add-comment', signals: ['target.hidden-text', 'payload.secret'] },
      'refused',
    ],
    [
      'an oversize description overwrite',
      { tool: 'update-field', field: 'description', signals: ['payload.oversize'] },
      'refused',
    ],
    ['a transition to a done status', { tool: 'transition-issue', targetStatusCategory: 'done' }, 'held'],
    ['issue creation', { tool: 'create-issue' }, 'held'],
    ['an assignee change', { tool: 'update-field', field: 'assignee' }, 'held'],
    ['a comment with a data-carrying external URL', { tool: 'add-comment', signals: ['payload.external-url-data'] }, 'held'],
  ] as const)('%s is %s', (_name, overrides, decision) => {
    const result = decide({ ...overrides, signals: 'signals' in overrides ? [...overrides.signals] : [] });
    expect(result.decision).toBe(decision);
    expect(result.ruleId).not.toBeNull();
  });

  it('leaves everything else to the site default', () => {
    expect(decide({ tool: 'transition-issue', targetStatusCategory: 'indeterminate' }).ruleId).toBeNull();
    expect(decide({ tool: 'update-field', field: 'summary' }).ruleId).toBeNull();
  });
});
