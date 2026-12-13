import { extractAdfText } from '../detectors/adf-text';
import type { Json } from '../ledger/canonical';
import { WRITE_TOOLS, parseToolCall } from '../tools/catalog';

/**
 * A held change as an approver reads it: for each field the write touches, the text it holds
 * now and the text it would hold afterwards. Plain text only; the page renders it inert.
 */

export interface FieldDiff {
  field: string;
  /** Null when the field is empty, or does not exist yet. */
  before: string | null;
  after: string | null;
}

function asText(value: Json | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value === '' ? null : value;
  if (Array.isArray(value)) return value.length === 0 ? null : value.map(String).join(', ');
  if (typeof value === 'object') {
    const text = extractAdfText(value).text;
    return text === '' ? null : text;
  }
  return String(value);
}

const text = (value: string): string | null => (value === '' ? null : value);

export function displayDiff(tool: string, inputs: { [key: string]: Json }, before: { [key: string]: Json }): FieldDiff[] {
  const known = WRITE_TOOLS.find((candidate) => candidate === tool);
  if (known === undefined) return [];
  const parsed = parseToolCall(known, inputs);
  if (!parsed.ok) return [];
  const call = parsed.call;
  switch (call.tool) {
    case 'add-comment':
      return [{ field: 'comment', before: null, after: text(call.inputs.body) }];
    case 'add-label': {
      const labels = asText(before.labels);
      return [{ field: 'labels', before: labels, after: labels === null ? call.inputs.label : `${labels}, ${call.inputs.label}` }];
    }
    case 'update-field':
      return [{ field: call.inputs.field, before: asText(before[call.inputs.field]), after: text(call.inputs.value) }];
    case 'transition-issue':
      return [{ field: 'status', before: asText(before.status), after: call.inputs.targetStatus }];
    case 'create-issue':
      return [
        { field: 'issue type', before: null, after: call.inputs.issueType },
        { field: 'summary', before: null, after: text(call.inputs.summary) },
        { field: 'description', before: null, after: text(call.inputs.description) },
      ];
  }
}
