import { describe, expect, it } from 'vitest';
import { textToAdf } from '../src/jira/adf';

describe('textToAdf', () => {
  it('wraps a single line in one paragraph', () => {
    expect(textToAdf('hello')).toEqual({
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }],
    });
  });

  it('makes one paragraph per line and keeps blank lines as empty paragraphs', () => {
    const doc = textToAdf('one\n\ntwo');
    expect(doc.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'one' }] },
      { type: 'paragraph' },
      { type: 'paragraph', content: [{ type: 'text', text: 'two' }] },
    ]);
  });

  it('normalises Windows and old Mac line endings', () => {
    expect(textToAdf('a\r\nb\rc').content).toHaveLength(3);
  });

  it('never emits an empty text node, which Jira rejects', () => {
    const nodes = textToAdf('\n\n').content.flatMap((paragraph) => paragraph.content ?? []);
    expect(nodes).toEqual([]);
  });

  it('keeps markup-looking text as literal text', () => {
    const doc = textToAdf('[~accountid:123] {code}x{code} <!-- hidden -->');
    expect(doc.content[0]?.content?.[0]).toEqual({
      type: 'text',
      text: '[~accountid:123] {code}x{code} <!-- hidden -->',
    });
  });
});
