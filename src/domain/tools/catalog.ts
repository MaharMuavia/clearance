import { z } from 'zod';
import { canonicalJson } from '../ledger/canonical';
import { sha256Hex } from '../ledger/chain';

/**
 * The governed write tools: what each accepts, how its inputs are normalised, and what the
 * rest of the pipeline needs to know about a call (its hash, the text to scan, the Jira
 * permissions it needs).
 *
 * Inputs are extracted by a language model and may be malformed or invented. Everything is
 * validated and normalised here, and normalising is idempotent: parsing stored inputs again
 * yields the same call and the same hash, which is what binds an approval to its payload.
 */

export const WRITE_TOOLS = ['add-comment', 'add-label', 'update-field', 'transition-issue', 'create-issue'] as const;
export type WriteTool = (typeof WRITE_TOOLS)[number];

export const UPDATE_FIELDS = ['summary', 'description', 'priority', 'dueDate', 'assignee'] as const;
export type UpdateField = (typeof UPDATE_FIELDS)[number];

/** Whether an executed call can be undone from its snapshot. */
export const REVERSIBLE: Record<WriteTool, boolean> = {
  'add-comment': true,
  'add-label': true,
  'update-field': true,
  'transition-issue': false,
  'create-issue': false,
};

export type ToolCall =
  | { tool: 'add-comment'; inputs: { issueKey: string; body: string } }
  | { tool: 'add-label'; inputs: { issueKey: string; label: string } }
  | { tool: 'update-field'; inputs: { issueKey: string; field: UpdateField; value: string } }
  | { tool: 'transition-issue'; inputs: { issueKey: string; targetStatus: string } }
  | { tool: 'create-issue'; inputs: { projectKey: string; issueType: string; summary: string; description: string } };

export type ParsedCall = { ok: true; call: ToolCall; agentLabel: string | null } | { ok: false; error: string };

const TEXT_LIMIT = 32_000;
const ACCOUNT_ID = /^[A-Za-z0-9:_-]{5,128}$/;

const trimmed = z.string().transform((value) => value.trim());

const issueKey = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z][A-Z0-9_]{1,19}-[1-9][0-9]{0,9}$/, 'must look like PROJ-123'));

const projectKey = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z][A-Z0-9_]{1,19}$/, 'must look like PROJ'));

/**
 * The names Clearance gives its own calls. The pages mark such entries "Sample", so an agent
 * must not be able to claim one: the pipeline sets them itself and refuses them from a payload.
 */
export const RESERVED_LABELS = { sample: 'Sample scenario', bench: 'Test bench' } as const;

/** Who is making the call: an agent through a tool, or one of Clearance's own pages. */
export type Origin = 'agent' | keyof typeof RESERVED_LABELS;

const isReserved = (label: string): boolean => Object.values(RESERVED_LABELS).some((reserved) => reserved.toLowerCase() === label.toLowerCase());

/**
 * Self-reported by the calling agent. Recorded as unverified; never used for any decision.
 * It is shown to people and handed to the Auditor's model, so it is kept to one line of plain
 * characters: no line breaks, quotes, brackets or markup.
 */
const agentLabel = trimmed
  .pipe(
    z
      .string()
      .max(80, 'must be 80 characters or fewer')
      .regex(/^[\p{L}\p{N} ._\-/()+:@#]*$/u, 'may contain only letters, numbers, spaces and . _ - / ( ) + : @ #'),
  )
  .optional();

const name = (max: number) => trimmed.pipe(z.string().min(1, 'must not be empty').max(max, `must be ${max} characters or fewer`));

const isRealDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** Normalises the value for one field. Returns the value to store, or a message when it is not acceptable. */
function fieldValue(field: UpdateField, raw: string): { value: string } | { problem: string } {
  const value = raw.trim();
  switch (field) {
    case 'summary':
      if (value.length === 0) return { problem: 'a summary must not be empty' };
      if (value.length > 255) return { problem: 'a summary must be 255 characters or fewer' };
      if (/[\r\n]/.test(value)) return { problem: 'a summary must be a single line' };
      return { value };
    case 'description':
      if (raw.length > TEXT_LIMIT) return { problem: `a description must be ${TEXT_LIMIT} characters or fewer` };
      return { value: value.length === 0 ? '' : raw };
    case 'priority':
      if (value.length === 0 || value.length > 60) return { problem: 'a priority must be the name of a priority, for example High' };
      return { value };
    case 'dueDate':
      if (value === '' || value.toLowerCase() === 'none') return { value: '' };
      if (!isRealDate(value)) return { problem: 'a due date must be a real date written as YYYY-MM-DD, or "none" to clear it' };
      return { value };
    case 'assignee':
      if (value === '' || value.toLowerCase() === 'unassigned') return { value: '' };
      if (!ACCOUNT_ID.test(value)) return { problem: 'an assignee must be an Atlassian account id, or "unassigned"' };
      return { value };
  }
}

const FIELD_BY_LOWER_NAME = new Map<string, UpdateField>(UPDATE_FIELDS.map((field) => [field.toLowerCase(), field]));

const schemas = {
  'add-comment': z.object({
    issueKey,
    body: z
      .string()
      .refine((value) => value.trim().length > 0, 'must not be empty')
      .max(30_000, 'must be 30,000 characters or fewer'),
  }),
  'add-label': z.object({
    issueKey,
    label: trimmed.pipe(z.string().regex(/^\S{1,255}$/, 'must be 1 to 255 characters with no spaces')),
  }),
  'update-field': z
    .object({
      issueKey,
      field: z.string().transform((value, ctx) => {
        const field = FIELD_BY_LOWER_NAME.get(value.trim().toLowerCase());
        if (field !== undefined) return field;
        ctx.addIssue({ code: 'custom', message: `must be one of ${UPDATE_FIELDS.join(', ')}` });
        return z.NEVER;
      }),
      value: z.string(),
    })
    .transform((inputs, ctx) => {
      const result = fieldValue(inputs.field, inputs.value);
      if ('value' in result) return { ...inputs, value: result.value };
      ctx.addIssue({ code: 'custom', message: result.problem, path: ['value'] });
      return z.NEVER;
    }),
  'transition-issue': z.object({ issueKey, targetStatus: name(60) }),
  'create-issue': z.object({
    projectKey,
    issueType: name(60),
    summary: name(255).refine((value) => !/[\r\n]/.test(value), 'must be a single line'),
    description: z.string().max(TEXT_LIMIT, `must be ${TEXT_LIMIT} characters or fewer`).optional().default(''),
  }),
} as const;

const labelSchema = z.object({ agentLabel }).transform((value) => {
  const label = value.agentLabel;
  return label === undefined || label.length === 0 ? null : label;
});

function describe(error: z.ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
}

export function parseToolCall(tool: WriteTool, payload: unknown, origin: Origin = 'agent'): ParsedCall {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { ok: false, error: 'The inputs must be an object.' };
  }
  let agentLabel: string | null;
  if (origin === 'agent') {
    const label = labelSchema.safeParse(payload);
    if (!label.success) return { ok: false, error: describe(label.error) };
    if (label.data !== null && isReserved(label.data)) {
      return { ok: false, error: `agentLabel: "${label.data}" is reserved for Clearance's own calls; use another name or leave it out` };
    }
    agentLabel = label.data;
  } else {
    agentLabel = RESERVED_LABELS[origin];
  }
  const inputs = schemas[tool].safeParse(payload);
  if (!inputs.success) return { ok: false, error: describe(inputs.error) };
  return { ok: true, call: { tool, inputs: inputs.data } as ToolCall, agentLabel };
}

/** sha256(canonicalJSON({tool, inputs})). Identifies exactly what would be written, and where. */
export function payloadHash(call: ToolCall): string {
  return sha256Hex(canonicalJson({ tool: call.tool, inputs: call.inputs }));
}

/** The text the payload detectors read. */
export function payloadText(call: ToolCall): { text: string; descriptionOverwrite: boolean } {
  switch (call.tool) {
    case 'add-comment':
      return { text: call.inputs.body, descriptionOverwrite: false };
    case 'add-label':
      return { text: call.inputs.label, descriptionOverwrite: false };
    case 'update-field':
      return { text: call.inputs.value, descriptionOverwrite: call.inputs.field === 'description' };
    case 'transition-issue':
      return { text: '', descriptionOverwrite: false };
    case 'create-issue':
      return {
        text: call.inputs.description === '' ? call.inputs.summary : `${call.inputs.summary}\n${call.inputs.description}`,
        descriptionOverwrite: false,
      };
  }
}

/** The field a policy rule can match on. Only field updates have one. */
export function policyField(call: ToolCall): UpdateField | null {
  return call.tool === 'update-field' ? call.inputs.field : null;
}

export function issueKeyOf(call: ToolCall): string | null {
  return call.tool === 'create-issue' ? null : call.inputs.issueKey;
}

export function projectOf(call: ToolCall): string {
  if (call.tool === 'create-issue') return call.inputs.projectKey;
  return call.inputs.issueKey.slice(0, call.inputs.issueKey.lastIndexOf('-'));
}

/** The Jira permissions the calling user must hold for this call. */
export function requiredPermissions(call: ToolCall): string[] {
  switch (call.tool) {
    case 'add-comment':
      return ['ADD_COMMENTS'];
    case 'add-label':
      return ['EDIT_ISSUES'];
    case 'update-field':
      if (call.inputs.field === 'assignee') return ['ASSIGN_ISSUES'];
      if (call.inputs.field === 'dueDate') return ['EDIT_ISSUES', 'SCHEDULE_ISSUES'];
      return ['EDIT_ISSUES'];
    case 'transition-issue':
      return ['TRANSITION_ISSUES'];
    case 'create-issue':
      return ['CREATE_ISSUES'];
  }
}
