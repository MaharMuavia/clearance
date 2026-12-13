import { withoutOverlaps } from './finding';
import type { Finding } from './finding';

/**
 * Credentials in content an agent is about to write into Jira, where everyone with access to
 * the issue (and every later agent) could read them.
 *
 * The excerpt of a finding names the kind of credential and its length. It never contains
 * any part of the credential, because findings are stored and shown to reviewers.
 */

const KNOWN: ReadonlyArray<{ technique: string; pattern: RegExp }> = [
  { technique: 'aws-access-key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { technique: 'github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { technique: 'github-token', pattern: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g },
  { technique: 'slack-token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { technique: 'stripe-key', pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { technique: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g },
  { technique: 'atlassian-api-token', pattern: /\bATATT3[A-Za-z0-9_=-]{20,}/g },
  { technique: 'llm-api-key', pattern: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g },
  { technique: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  { technique: 'private-key', pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g },
];

/** name = value, where the name says it is a credential and the value looks like one. */
const ASSIGNMENT =
  /\b(?:password|passwd|pwd|client[_-]?secret|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|token)\b\s*[:=]\s*["']?([^\s"']{8,})/gi;

const looksLikeValue = (value: string): boolean =>
  /[A-Za-z]/.test(value) && /[0-9]/.test(value) && !/^[$<{%[]/.test(value);

const redacted = (technique: string, length: number): string => `${technique} [redacted, ${length} chars]`;

export function findSecrets(text: string): Finding[] {
  const findings: Finding[] = [];
  for (const { technique, pattern } of KNOWN) {
    for (const match of text.matchAll(pattern)) {
      findings.push({ technique, offset: match.index, length: match[0].length, excerpt: redacted(technique, match[0].length) });
    }
  }
  for (const match of text.matchAll(ASSIGNMENT)) {
    const value = match[1] ?? '';
    if (!looksLikeValue(value)) continue;
    findings.push({
      technique: 'assignment',
      offset: match.index,
      length: match[0].length,
      excerpt: redacted('assignment', value.length),
    });
  }
  return withoutOverlaps(findings);
}
