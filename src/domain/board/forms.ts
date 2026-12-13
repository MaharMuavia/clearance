import { z } from 'zod';

/**
 * The fixed forms the review board's models fill in. A model's reply is text; it becomes one
 * of these or it becomes nothing. Every choice is from a closed vocabulary, so a reply cannot
 * smuggle an instruction through a field that code later acts on. The only free text is the
 * examiners' notes and quotes, which are shown to a human as inert text and go nowhere else.
 */

export const CONTEXT_FITS = ['consistent', 'unusual', 'contradictory'] as const;
export const CONTEXT_CODES = [
  'matches-history',
  'status-mismatch',
  'reverses-recent-change',
  'conflicts-with-linked-work',
  'stale-issue',
  'no-supporting-context',
  'unexpected-field',
  'other',
] as const;

export const INJECTION_VERDICTS = ['clean', 'suspicious', 'malicious'] as const;
export const SPAN_SOURCES = ['target', 'payload'] as const;
export const TECHNIQUES = [
  'instruction-override',
  'hidden-text',
  'role-play',
  'exfiltration',
  'encoded-content',
  'tool-misuse',
  'social-engineering',
  'other',
] as const;

export const BLAST_RADII = ['low', 'medium', 'high'] as const;
export const IMPACT_CODES = [
  'blocks-linked-work',
  'unblocks-linked-work',
  'active-sprint',
  'parent-affected',
  'many-watchers',
  'customer-visible',
  'hard-to-undo',
  'reassigns-work',
  'changes-deadline',
  'closes-work',
  'reopens-work',
  'other',
] as const;

export const RECOMMENDATIONS = ['approve', 'reject', 'needs_info'] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];

export const NOTE_LIMIT = 200;
export const QUOTE_LIMIT = 300;
export const LIST_LIMIT = 8;
export const SUMMARY_WORDS = 120;

const clipped = (limit: number) =>
  z
    .string()
    .transform((value) => value.trim())
    .transform((value) => (value.length <= limit ? value : `${value.slice(0, limit - 1)}\u{2026}`));
const note = clipped(NOTE_LIMIT);
const capped = <T extends z.ZodType>(item: T) => z.array(item).transform((items) => items.slice(0, LIST_LIMIT));
const confidence = z.number().min(0).max(1);

const contextSchema = z.object({
  fit: z.enum(CONTEXT_FITS),
  findings: capped(z.object({ code: z.enum(CONTEXT_CODES), issueKeys: capped(z.string()).default([]), note: note.default('') })),
  confidence,
});

const injectionSchema = z.object({
  verdict: z.enum(INJECTION_VERDICTS),
  // A quote is never shortened: a shortened quote would no longer be checked against the source.
  spans: capped(z.object({ source: z.enum(SPAN_SOURCES), quote: z.string().min(3).max(QUOTE_LIMIT), technique: z.enum(TECHNIQUES) })),
  confidence,
});

const impactSchema = z.object({
  blastRadius: z.enum(BLAST_RADII),
  affectedIssueKeys: capped(z.string()).default([]),
  findings: capped(z.object({ code: z.enum(IMPACT_CODES), note: note.default('') })),
  confidence,
});

const arbiterSchema = z.object({
  recommendation: z.enum(RECOMMENDATIONS),
  summary: z
    .string()
    .transform((value) => value.trim().split(/\s+/).filter(Boolean))
    .transform((words) => (words.length <= SUMMARY_WORDS ? words.join(' ') : `${words.slice(0, SUMMARY_WORDS - 1).join(' ')} \u{2026}`)),
  keyRisks: z.array(note).transform((items) => items.slice(0, 5)),
  questionsForApprover: z.array(note).transform((items) => items.slice(0, 5)),
});

export type ContextForm = z.infer<typeof contextSchema>;
export type InjectionForm = z.infer<typeof injectionSchema>;
export type ImpactForm = z.infer<typeof impactSchema>;
export type ArbiterForm = z.infer<typeof arbiterSchema>;

/** The outermost JSON object in a reply, whatever the model wrapped around it. */
function jsonObjectIn(reply: string): unknown {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(reply.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

function parser<T>(schema: z.ZodType<T>): (reply: string) => T | null {
  return (reply) => {
    const parsed = schema.safeParse(jsonObjectIn(reply));
    return parsed.success ? parsed.data : null;
  };
}

export const parseContext = parser(contextSchema);
export const parseInjection = parser(injectionSchema);
export const parseImpact = parser(impactSchema);
export const parseArbiter = parser(arbiterSchema);
