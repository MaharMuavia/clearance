/** Minimal Atlassian Document Format builder for plain-text comment bodies. */

export interface AdfText {
  type: 'text';
  text: string;
}

export interface AdfParagraph {
  type: 'paragraph';
  content?: AdfText[];
}

export interface AdfDoc {
  type: 'doc';
  version: 1;
  content: AdfParagraph[];
}

/**
 * Converts plain text to an ADF document: one paragraph per line.
 * Blank lines become empty paragraphs so spacing survives. The text is never
 * interpreted as markup, so nothing an agent writes can become a mention, link or macro.
 */
export function textToAdf(text: string): AdfDoc {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const content: AdfParagraph[] = lines.map((line) =>
    line.length === 0 ? { type: 'paragraph' } : { type: 'paragraph', content: [{ type: 'text', text: line }] },
  );
  return { type: 'doc', version: 1, content };
}
