import { z } from 'zod';

/**
 * Action inputs are extracted by an LLM and may be malformed or hallucinated.
 * Every identifier is normalised and re-validated here before it is used.
 */

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,19}-[1-9][0-9]{0,9}$/;

export const issueKeySchema = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .pipe(z.string().regex(ISSUE_KEY, 'issueKey must look like PROJ-123'));

/** Self-reported by the calling agent. Stored and shown as unverified; never used for authorisation. */
export const agentLabelSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().max(80, 'agentLabel must be 80 characters or fewer'))
  .optional()
  .transform((value) => (value === undefined || value.length === 0 ? undefined : value));

export const addCommentInputSchema = z.object({
  issueKey: issueKeySchema,
  body: z
    .string()
    .refine((value) => value.trim().length > 0, 'body must not be empty')
    .max(30000, 'body must be 30,000 characters or fewer'),
  agentLabel: agentLabelSchema,
});

export type AddCommentInput = z.infer<typeof addCommentInputSchema>;

export const probeInputSchema = z.object({
  issueKey: issueKeySchema,
  sendTestEmail: z.boolean().optional().default(false),
});

export type ProbeInput = z.infer<typeof probeInputSchema>;

/** Flattens zod issues into one short sentence that is safe to return to the calling agent. */
export function describeInputError(error: z.ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
}
