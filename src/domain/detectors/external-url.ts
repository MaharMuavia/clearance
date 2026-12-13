import type { ExtractedText } from './adf-text';
import type { Finding } from './finding';

/**
 * Links to other sites whose query string is long enough to carry data out: the classic way
 * to leak something through a comment is a link or image URL with the data in a parameter.
 * Short, ordinary queries (a search term, a page number, a video id) are ignored, and so is
 * the Jira site itself.
 */

export const PARAMETER_LIMIT = 32;
export const QUERY_LIMIT = 96;

const URL_IN_TEXT = /https?:\/\/[^\s<>"'`\])}]+/gi;

function isInternal(hostname: string, internalHosts: readonly string[]): boolean {
  return internalHosts.some((host) => {
    const internal = host.trim().toLowerCase();
    return internal !== '' && (hostname === internal || hostname.endsWith(`.${internal}`));
  });
}

function inspect(candidate: string, internalHosts: readonly string[]): { technique: string; excerpt: string } | null {
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const hostname = url.hostname.toLowerCase();
  if (isInternal(hostname, internalHosts)) return null;

  const queryLength = Math.max(0, url.search.length - 1);
  let longest = 0;
  for (const value of url.searchParams.values()) longest = Math.max(longest, value.length);

  const technique = longest >= PARAMETER_LIMIT ? 'long-parameter' : queryLength >= QUERY_LIMIT ? 'long-query' : null;
  if (technique === null) return null;
  // The host is shown; the query, which may hold the data, is not.
  return { technique, excerpt: `${hostname.slice(0, 80)} (query: ${queryLength} chars)` };
}

export function findDataUrls(input: ExtractedText, internalHosts: readonly string[]): Finding[] {
  const findings = new Map<string, Finding>();
  const add = (offset: number, length: number, candidate: string): void => {
    const result = inspect(candidate, internalHosts);
    if (result !== null) findings.set(`${offset}:${length}`, { ...result, offset, length });
  };

  for (const match of input.text.matchAll(URL_IN_TEXT)) {
    const candidate = match[0].replace(/[.,;:!?]+$/, '');
    add(match.index, candidate.length, candidate);
  }
  for (const link of input.links) add(link.start, link.end - link.start, link.href);

  return [...findings.values()].sort((a, b) => a.offset - b.offset);
}
