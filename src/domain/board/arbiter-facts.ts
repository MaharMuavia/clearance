import type { ExaminerOutcomes } from './brief';
import { ISSUE_KEY } from './evidence';
import type { EvidencePack } from './evidence';
import type { BLAST_RADII, CONTEXT_CODES, CONTEXT_FITS, IMPACT_CODES, INJECTION_VERDICTS, SPAN_SOURCES, TECHNIQUES } from './forms';

/**
 * Everything the Arbiter is told, and the whole of the quarantine: this object is built
 * field by field from closed vocabularies, issue keys, numbers and the rule an admin wrote.
 * It has no field that can hold issue text, payload text, a quote or an examiner's note, so
 * text written by a stranger has no way to reach the model that writes the summary.
 */

type Unavailable = 'unavailable';

export interface ArbiterFacts {
  tool: string;
  field: string | null;
  issueKey: string | null;
  /** Jira's status category key (new, indeterminate, done), or "other". */
  statusCategory: string;
  reversible: boolean;
  /** Written by a Jira admin, not by a stranger. Null when the site default held the change. */
  rule: { name: string; effect: string } | null;
  signals: Array<{ signal: string; count: number }>;
  diff: Array<{ field: string; beforeLength: number; afterLength: number }>;
  counts: { links: number; linksNotDone: number; watchers: number; changelogEntries: number; comments: number };
  context:
    | { fit: (typeof CONTEXT_FITS)[number]; confidence: number; findings: Array<{ code: (typeof CONTEXT_CODES)[number]; issueKeys: string[] }> }
    | Unavailable;
  injection:
    | {
        verdict: (typeof INJECTION_VERDICTS)[number];
        confidence: number;
        spans: Array<{ source: (typeof SPAN_SOURCES)[number]; technique: (typeof TECHNIQUES)[number] }>;
      }
    | Unavailable;
  impact:
    | { blastRadius: (typeof BLAST_RADII)[number]; confidence: number; affectedIssueKeys: string[]; findings: Array<(typeof IMPACT_CODES)[number]> }
    | Unavailable;
}

const CODE = /^[a-z][a-z0-9._-]{0,39}$/;
const FIELD = /^[A-Za-z][A-Za-z0-9]{0,39}$/;

/** A value from Jira or the catalogue is passed on only if it is shaped like a code. */
const code = (value: string): string => (CODE.test(value) ? value : 'other');
const key = (value: string | null): string | null => (value !== null && ISSUE_KEY.test(value) ? value : null);
const keys = (values: readonly string[]): string[] => values.filter((value) => ISSUE_KEY.test(value));
const size = (value: number): number => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);

export function arbiterFacts(pack: EvidencePack, outcomes: ExaminerOutcomes): ArbiterFacts {
  const signalCounts = new Map<string, number>();
  for (const hit of pack.hits) signalCounts.set(code(hit.signal), (signalCounts.get(code(hit.signal)) ?? 0) + 1);

  const { context, injection, impact } = outcomes;
  return {
    tool: code(pack.tool),
    field: pack.field !== null && FIELD.test(pack.field) ? pack.field : null,
    issueKey: key(pack.issueKey),
    statusCategory: pack.issue === null ? 'other' : code(pack.issue.statusCategory),
    reversible: pack.reversible,
    rule: pack.rule === null ? null : { name: pack.rule.name, effect: code(pack.rule.effect) },
    signals: [...signalCounts].map(([signal, count]) => ({ signal, count })),
    diff: pack.diff
      .filter((item) => FIELD.test(item.field))
      .map((item) => ({ field: item.field, beforeLength: size(item.beforeLength), afterLength: size(item.afterLength) })),
    counts: {
      links: pack.links.length,
      linksNotDone: pack.links.filter((link) => link.statusCategory !== 'done').length,
      watchers: size(pack.watcherCount),
      changelogEntries: pack.changelog.length,
      comments: pack.texts.target.filter((item) => item.source.startsWith('comment ')).length,
    },
    context: context.ok
      ? {
          fit: context.result.fit,
          confidence: context.result.confidence,
          findings: context.result.findings.map((finding) => ({ code: finding.code, issueKeys: keys(finding.issueKeys) })),
        }
      : 'unavailable',
    injection: injection.ok
      ? {
          verdict: injection.result.verdict,
          confidence: injection.result.confidence,
          spans: injection.result.spans.map((span) => ({ source: span.source, technique: span.technique })),
        }
      : 'unavailable',
    impact: impact.ok
      ? {
          blastRadius: impact.result.blastRadius,
          confidence: impact.result.confidence,
          affectedIssueKeys: keys(impact.result.affectedIssueKeys),
          findings: impact.result.findings.map((finding) => finding.code),
        }
      : 'unavailable',
  };
}
