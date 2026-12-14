import { describe, expect, it } from 'vitest';
import { collectPages } from '../src/jira/pages';

/** Jira lists come a page at a time. A reader who can browse many projects must get them all. */
describe('reading a paged Jira list', () => {
  const pagesOf = (sizes: number[]) => {
    const asked: number[] = [];
    let n = 0;
    return {
      asked,
      fetch: async (startAt: number) => {
        asked.push(startAt);
        const size = sizes[asked.length - 1] ?? 0;
        const values = Array.from({ length: size }, () => `item-${(n += 1)}`);
        return { ok: true as const, values, isLast: asked.length >= sizes.length };
      },
    };
  };

  it('reads until Jira says it is the last page', async () => {
    const source = pagesOf([100, 100, 30]);
    const all = await collectPages(source.fetch, 10);
    expect(all).toMatchObject({ ok: true });
    expect(all.ok && all.values).toHaveLength(230);
    expect(source.asked).toEqual([0, 100, 200]);
  });

  it('stops at an empty page even when Jira does not say it is the last', async () => {
    const asked: number[] = [];
    const all = await collectPages(async (startAt) => {
      asked.push(startAt);
      return { ok: true as const, values: startAt === 0 ? ['a', 'b'] : [], isLast: false };
    }, 10);
    expect(all.ok && all.values).toEqual(['a', 'b']);
    expect(asked).toEqual([0, 2]);
  });

  it('stops after the page limit and says the list is not complete', async () => {
    const source = pagesOf([100, 100, 100, 100]);
    const all = await collectPages(source.fetch, 2);
    expect(all).toMatchObject({ ok: true, complete: false });
    expect(all.ok && all.values).toHaveLength(200);
  });

  it('gives back the failure of any page', async () => {
    const all = await collectPages(async (startAt) => (startAt === 0 ? { ok: true as const, values: ['a'], isLast: false } : { ok: false as const, failure: 'HTTP_500' }), 10);
    expect(all).toEqual({ ok: false, failure: 'HTTP_500' });
  });
});
