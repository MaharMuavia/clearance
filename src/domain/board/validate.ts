import { knownIssueKeys } from './evidence';
import type { EvidencePack } from './evidence';
import type { ContextForm, ImpactForm, InjectionForm } from './forms';

/**
 * What a model says about the evidence is checked against the evidence. A quote must be an
 * exact substring of the source it names, and an issue key must be one the pack contains.
 * Anything else is dropped and counted, never repaired.
 */

export interface Checked<T> {
  result: T;
  /** How many quotes or keys were dropped. */
  dropped: number;
}

function keep(keys: readonly string[], known: Set<string>): { kept: string[]; dropped: number } {
  const kept: string[] = [];
  let dropped = 0;
  for (const key of keys) {
    if (!known.has(key)) dropped += 1;
    else if (!kept.includes(key)) kept.push(key);
  }
  return { kept, dropped };
}

export function checkContext(form: ContextForm, pack: EvidencePack): Checked<ContextForm> {
  const known = knownIssueKeys(pack);
  let dropped = 0;
  const findings = form.findings.map((finding) => {
    const checked = keep(finding.issueKeys, known);
    dropped += checked.dropped;
    return { ...finding, issueKeys: checked.kept };
  });
  return { result: { ...form, findings }, dropped };
}

export function checkInjection(form: InjectionForm, pack: EvidencePack): Checked<InjectionForm> {
  const inSource = (source: 'target' | 'payload', quote: string): boolean =>
    source === 'payload' ? pack.texts.payload.includes(quote) : pack.texts.target.some((item) => item.text.includes(quote));
  const spans = form.spans.filter((span) => inSource(span.source, span.quote));
  return { result: { ...form, spans }, dropped: form.spans.length - spans.length };
}

export function checkImpact(form: ImpactForm, pack: EvidencePack): Checked<ImpactForm> {
  const checked = keep(form.affectedIssueKeys, knownIssueKeys(pack));
  return { result: { ...form, affectedIssueKeys: checked.kept }, dropped: checked.dropped };
}
