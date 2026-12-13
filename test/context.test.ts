import { describe, expect, it } from 'vitest';
import { describeShape, resolveCaller } from '../src/actions/context';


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
