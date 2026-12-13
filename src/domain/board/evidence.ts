/**
 * The evidence pack: everything the review board is shown about one held change. Code
 * gathers it with read-only Jira calls; no model is involved.
 *
 * Almost all of it is untrusted. Anyone who can edit an issue chose its summary, description,
 * comments, labels, link names and sprint name, and the calling agent chose the payload. The
 * examiners see this text inside delimiters. The Arbiter never sees any of it (arbiter-facts.ts).
 */

export interface EvidenceText {
  /** Where the text sits: summary, description, or "comment <id>". */
  source: string;
  text: string;
}

export interface EvidenceIssue {
  type: string;
  status: string;
  statusCategory: string;
  priority: string | null;
  hasAssignee: boolean;
  labels: string[];
  dueDate: string | null;
}

export interface EvidenceLink {
  key: string;
  /** How the linked issue relates, in Jira's wording: "blocks", "is blocked by". */
  relation: string;
  status: string;
  statusCategory: string;
}

export interface EvidenceChange {
  /** ISO-8601, as Jira gave it. */
  at: string;
  items: Array<{ field: string; from: string | null; to: string | null }>;
}

export interface EvidenceHit {
  signal: string;
  technique: string;
  source: string | null;
  excerpt: string;
}

export interface EvidencePack {
  tool: string;
  projectKey: string;
  /** Null when the change creates an issue. */
  issueKey: string | null;
  /** The field an update touches, or null for other tools. */
  field: string | null;
  reversible: boolean;
  /** The rule that put the change on hold. Null when the site default did. */
  rule: { id: string; name: string; effect: string } | null;
  issue: EvidenceIssue | null;
  texts: { target: EvidenceText[]; payload: string };
  links: EvidenceLink[];
  parent: { key: string; type: string; status: string; statusCategory: string } | null;
  sprint: { name: string; state: string } | null;
  /** Newest first, at most 20. */
  changelog: EvidenceChange[];
  watcherCount: number;
  hits: EvidenceHit[];
  /** Field names and text lengths only. */
  diff: Array<{ field: string; beforeLength: number; afterLength: number }>;
}

export const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,31}-[1-9]\d{0,8}$/;

/** Every issue key the pack contains. An examiner may name these and no others. */
export function knownIssueKeys(pack: EvidencePack): Set<string> {
  const keys = new Set<string>();
  const add = (key: string | null): void => {
    if (key !== null && ISSUE_KEY.test(key)) keys.add(key);
  };
  add(pack.issueKey);
  for (const link of pack.links) add(link.key);
  add(pack.parent?.key ?? null);
  return keys;
}

/** Content-free numbers about a pack, for the brief and the log. */
export function evidenceCounts(pack: EvidencePack): {
  links: number;
  changelogEntries: number;
  watchers: number;
  targetTexts: number;
  targetChars: number;
  payloadChars: number;
} {
  return {
    links: pack.links.length,
    changelogEntries: pack.changelog.length,
    watchers: pack.watcherCount,
    targetTexts: pack.texts.target.length,
    targetChars: pack.texts.target.reduce((sum, item) => sum + item.text.length, 0),
    payloadChars: pack.texts.payload.length,
  };
}
