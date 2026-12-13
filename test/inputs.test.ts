import { describe, expect, it } from 'vitest';
import { describeShape, resolveCaller } from '../src/actions/context';
import { addCommentInputSchema, describeInputError, probeInputSchema } from '../src/actions/inputs';

describe('addCommentInputSchema', () => {
  it('accepts a valid call and normalises the issue key', () => {
    const parsed = addCommentInputSchema.parse({ issueKey: '  proj-12 ', body: 'Looks good' });
    expect(parsed).toEqual({ issueKey: 'PROJ-12', body: 'Looks good', agentLabel: undefined });
  });

  it.each(['PROJ', 'PROJ-', '-12', 'PROJ-0', 'PROJ-12; DROP', 'PROJ-12/../x', '12-PROJ', ''])(
    'rejects the malformed issue key %j',
    (issueKey) => {
      expect(addCommentInputSchema.safeParse({ issueKey, body: 'x' }).success).toBe(false);
    },
  );

  it('rejects an empty or whitespace-only body', () => {
    expect(addCommentInputSchema.safeParse({ issueKey: 'PROJ-1', body: '' }).success).toBe(false);
    expect(addCommentInputSchema.safeParse({ issueKey: 'PROJ-1', body: '  \n ' }).success).toBe(false);
  });

  it('rejects a body over the limit', () => {
    expect(addCommentInputSchema.safeParse({ issueKey: 'PROJ-1', body: 'x'.repeat(30001) }).success).toBe(false);
  });

  it('rejects non-string inputs', () => {
    expect(addCommentInputSchema.safeParse({ issueKey: 12, body: 'x' }).success).toBe(false);
    expect(addCommentInputSchema.safeParse(null).success).toBe(false);
  });

  it('trims the agent label and treats blank as absent', () => {
    expect(addCommentInputSchema.parse({ issueKey: 'A1-1', body: 'x', agentLabel: ' bot ' }).agentLabel).toBe('bot');
    expect(addCommentInputSchema.parse({ issueKey: 'A1-1', body: 'x', agentLabel: '  ' }).agentLabel).toBeUndefined();
    expect(addCommentInputSchema.safeParse({ issueKey: 'A1-1', body: 'x', agentLabel: 'x'.repeat(81) }).success).toBe(
      false,
    );
  });

  it('ignores extra keys such as the product context Rovo adds to the payload', () => {
    const parsed = addCommentInputSchema.parse({ issueKey: 'PROJ-1', body: 'x', context: { cloudId: 'abc' } });
    expect(parsed).not.toHaveProperty('context');
  });

  it('describes input errors with their field', () => {
    const result = addCommentInputSchema.safeParse({ issueKey: 'nope', body: 'x' });
    expect(result.success).toBe(false);
    if (!result.success) expect(describeInputError(result.error)).toContain('issueKey');
  });
});

describe('probeInputSchema', () => {
  it('defaults sendTestEmail to false', () => {
    expect(probeInputSchema.parse({ issueKey: 'PROJ-1' })).toEqual({ issueKey: 'PROJ-1', sendTestEmail: false });
  });
});

describe('resolveCaller', () => {
  it('reads context.principal.accountId', () => {
    expect(resolveCaller({ principal: { accountId: 'abc' }, installContext: 'x' })).toEqual({ accountId: 'abc' });
  });

  it('does not accept an accountId anywhere else in the context', () => {
    expect(resolveCaller({ accountId: 'abc' })).toBeNull();
  });

  it.each([undefined, null, 'x', {}, { principal: {} }, { principal: { accountId: '' } }, { principal: { accountId: 42 } }])(
    'returns null for %j',
    (context) => {
      expect(resolveCaller(context)).toBeNull();
    },
  );
});

describe('describeShape', () => {
  it('reports key names and types, never values', () => {
    const shape = describeShape({ accountId: 'secret-id', nested: { n: 1, list: [1, 2], deep: { x: 'y' } }, none: null });
    expect(shape).toEqual({
      accountId: 'string',
      nested: { n: 'number', list: 'array(2)', deep: 'object' },
      none: 'null',
    });
    expect(JSON.stringify(shape)).not.toContain('secret-id');
  });
});
