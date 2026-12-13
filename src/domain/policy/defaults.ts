import { TARGET_SIGNALS } from '../signals';
import type { Effect, Rule, RuleMatch } from './model';

/** The effect used when no rule matches, until an admin changes it. */
export const DEFAULT_EFFECT: Effect = 'hold';

interface Seed {
  name: string;
  effect: Effect;
  reason: string;
  match: Partial<RuleMatch>;
}

/**
 * The rules a new installation starts with, in evaluation order.
 *
 * Tainted payloads are refused before tainted targets are held: a refused write never reaches
 * a reviewer, while a write to a tainted issue is held (not refused) so that nobody can make
 * an issue unwritable just by pasting text into it.
 */
const SEEDS: readonly Seed[] = [
  {
    name: 'Refuse tainted content',
    effect: 'refuse',
    reason: 'The content carries a secret, hidden text, or an instruction aimed at an AI.',
    match: { signals: ['payload.secret', 'payload.hidden-text', 'payload.ai-instruction'] },
  },
  {
    name: 'Hold writes to a tainted issue',
    effect: 'hold',
    reason: 'The issue contains hidden text, an AI-directed instruction, or an encoded blob. A human should look first.',
    match: { signals: [...TARGET_SIGNALS] },
  },
  {
    name: 'Refuse oversize description overwrites',
    effect: 'refuse',
    reason: 'Replacing a description with more than 5,000 characters is not allowed for agents.',
    match: { tools: ['update-field'], fields: ['description'], signals: ['payload.oversize'] },
  },
  {
    name: 'Hold transitions to Done',
    effect: 'hold',
    reason: 'Closing work needs a human sign-off.',
    match: { tools: ['transition-issue'], targetStatusCategories: ['done'] },
  },
  {
    name: 'Hold issue creation',
    effect: 'hold',
    reason: 'New issues created by an agent need a human sign-off.',
    match: { tools: ['create-issue'] },
  },
  {
    name: 'Hold assignee changes',
    effect: 'hold',
    reason: 'Reassigning work needs a human sign-off.',
    match: { tools: ['update-field'], fields: ['assignee'] },
  },
  {
    name: 'Hold links that carry data',
    effect: 'hold',
    reason: 'The content includes an external link with data in its query string.',
    match: { signals: ['payload.external-url-data'] },
  },
  {
    name: 'Allow comments and labels',
    effect: 'allow',
    reason: 'Comments and labels are low risk and can be reverted.',
    match: { tools: ['add-comment', 'add-label'] },
  },
];

export function defaultRules(newId: () => string): Rule[] {
  return SEEDS.map((seed, index) => ({
    id: newId(),
    name: seed.name,
    enabled: true,
    priority: (index + 1) * 10,
    effect: seed.effect,
    reason: seed.reason,
    rateCap: null,
    match: {
      tools: ['*'],
      projects: ['*'],
      issueTypes: ['*'],
      actorGroups: ['*'],
      targetStatuses: [],
      targetStatusCategories: [],
      fields: [],
      signals: [],
      ...seed.match,
    },
  }));
}
