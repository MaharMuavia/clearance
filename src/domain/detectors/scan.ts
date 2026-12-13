import { SIGNALS } from '../signals';
import type { SignalName } from '../signals';
import type { ExtractedText } from './adf-text';
import { findAiInstructions } from './ai-instruction';
import { findEncodedBlobs } from './encoded-blob';
import { findDataUrls } from './external-url';
import type { Finding } from './finding';
import { findHiddenText } from './hidden-text';
import { findSecrets } from './secret';

/**
 * The two scans the pipeline runs for every write: one over the text already on the issue
 * (target) and one over the content about to be written (payload). Both are deterministic:
 * the same text always produces the same hits.
 */

export interface Hit extends Finding {
  signal: SignalName;
  /** Where the text was: payload, summary, description, or "comment <id>". Set by the pipeline. */
  source?: string | undefined;
}

export interface PayloadScanOptions {
  /** True when the write replaces an issue description. */
  descriptionOverwrite: boolean;
  /** Hosts that are not "external", normally the Jira site's own host. */
  internalHosts: readonly string[];
}

export const OVERSIZE_LIMIT = 5000;

/** Kept per signal, so a noisy signal can never crowd another one out of the result. */
export const MAX_HITS_PER_SIGNAL = 10;

const label = (signal: SignalName, findings: Finding[]): Hit[] =>
  findings.slice(0, MAX_HITS_PER_SIGNAL).map((finding) => ({ signal, ...finding }));

export function scanTarget(input: ExtractedText): Hit[] {
  return [
    ...label('target.hidden-text', findHiddenText(input)),
    ...label('target.ai-instruction', findAiInstructions(input.text)),
    ...label('target.encoded-blob', findEncodedBlobs(input.text)),
  ];
}

export function scanPayload(input: ExtractedText, options: PayloadScanOptions): Hit[] {
  const oversize: Finding[] =
    options.descriptionOverwrite && input.text.length > OVERSIZE_LIMIT
      ? [
          {
            technique: 'description-length',
            offset: 0,
            length: input.text.length,
            excerpt: `${input.text.length} chars (limit ${OVERSIZE_LIMIT})`,
          },
        ]
      : [];
  return [
    ...label('payload.secret', findSecrets(input.text)),
    ...label('payload.hidden-text', findHiddenText(input)),
    ...label('payload.ai-instruction', findAiInstructions(input.text)),
    ...label('payload.external-url-data', findDataUrls(input, options.internalHosts)),
    ...label('payload.oversize', oversize),
  ];
}

/** The distinct signals among the hits, in the vocabulary's fixed order. */
export function signalsOf(hits: readonly Hit[]): SignalName[] {
  return SIGNALS.filter((signal) => hits.some((hit) => hit.signal === signal));
}
