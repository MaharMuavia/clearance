import { describe, expect, it } from 'vitest';
import { briefRepo } from '../src/db/brief-repo';
import type { SqlPort } from '../src/db/sql';
import { emptyBrief } from '../src/domain/board/brief';

/** A SqlPort that records what it was asked and answers from a canned list. */
function db(rows: unknown[] = [], changed = 1) {
  const asked: Array<{ query: string; params: readonly unknown[] }> = [];
  const port: SqlPort = {
    select: async (query, params = []) => {
      asked.push({ query, params });
      return rows;
    },
    run: async (query, params = []) => {
      asked.push({ query, params });
      return changed;
    },
    ddl: async () => undefined,
  };
  return { port, asked };
}

/** What Forge SQL hands back: BIGINT as a string, INT as a number, TEXT as a string. */
const row = (overrides: Record<string, unknown> = {}) => ({
  request_id: 'req-1',
  status: 'queued',
  brief_json: '{}',
  model: null,
  input_tokens: 0,
  output_tokens: 0,
  created_at: '1797000000123',
  updated_at: '1797000000456',
  ...overrides,
});

describe('the brief store', () => {
  it('reads a queued review as "no brief yet"', async () => {
    const { port } = db([row()]);
    expect(await briefRepo(port).get('req-1')).toEqual({
      requestId: 'req-1',
      status: 'queued',
      brief: null,
      model: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt: 1_797_000_000_123,
      updatedAt: 1_797_000_000_456,
    });
  });

  it('reads back the brief it saved', async () => {
    const brief = { ...emptyBrief('claude-haiku-5-5', 'over-budget', 12), usage: { inputTokens: 40, outputTokens: 7, calls: 1, estimated: false } };
    const write = db();
    await briefRepo(write.port).save('req-1', brief, 99);
    const params = write.asked[0]?.params ?? [];
    expect(params).toEqual(['unavailable', JSON.stringify(brief), 'claude-haiku-5-5', 40, 7, 99, 'req-1']);

    const read = db([row({ status: 'unavailable', brief_json: params[1], model: 'claude-haiku-5-5', input_tokens: 40, output_tokens: 7 })]);
    expect(await briefRepo(read.port).get('req-1')).toMatchObject({ status: 'unavailable', brief, inputTokens: 40, outputTokens: 7 });
  });

  it('treats a damaged body as no brief, and refuses a row it cannot read at all', async () => {
    expect((await briefRepo(db([row({ brief_json: '{"version":' })]).port).get('req-1'))?.brief).toBeNull();
    expect((await briefRepo(db([row({ brief_json: '{"version":2,"status":"complete"}' })]).port).get('req-1'))?.brief).toBeNull();
    await expect(briefRepo(db([row({ status: 'approved' })]).port).get('req-1')).rejects.toThrow(/unreadable/);
    expect(await briefRepo(db([]).port).get('req-1')).toBeNull();
  });

  it('claims a review only from queued, so it runs once', async () => {
    const won = db([], 1);
    expect(await briefRepo(won.port).claim('req-1', 5)).toBe(true);
    expect(won.asked[0]?.query).toMatch(/status = 'running'.*WHERE request_id = \? AND status = 'queued'/s);
    expect(await briefRepo(db([], 0).port).claim('req-1', 5)).toBe(false);
  });

  it('queues again over an existing row, emptying the old brief', async () => {
    const { port, asked } = db();
    await briefRepo(port).queue('req-1', 7);
    expect(asked[0]?.query).toMatch(/ON DUPLICATE KEY UPDATE status = 'queued', brief_json = '\{\}'/);
    expect(asked[0]?.params).toEqual(['req-1', 7, 7, 7]);
  });
});
