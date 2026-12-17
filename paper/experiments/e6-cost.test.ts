import { cpus } from 'node:os';
import { test } from 'vitest';
import { sealEntry } from '../../src/domain/ledger/chain';
import type { StoredEntry } from '../../src/domain/ledger/chain';
import { verifyChain } from '../../src/domain/ledger/verify';
import { fromPlainText } from '../../src/domain/detectors/adf-text';
import { scanPayload, scanTarget, signalsOf } from '../../src/domain/detectors/scan';
import { defaultRules } from '../../src/domain/policy/defaults';
import { evaluatePolicy } from '../../src/domain/policy/evaluate';
import { quantile, rng, save } from './lib';

const WORDS = 'the login page fails after update customer reports error timeout in version service should return value when user clicks save button agent review ticket before release please check logs https://example.com/docs?page=2 config team'.split(' ');

test('E6 cost of the checks', () => {
  const random = rng(6);
  const rules = defaultRules(() => String(random()));
  const round = (x: number): number => Math.round(x * 1000) / 1000;
  const text = (length: number): string => {
    let out = '';
    while (out.length < length) out += `${WORDS[Math.floor(random() * WORDS.length)]} `;
    return out.slice(0, length);
  };
  const once = (sample: string): void => {
    const hits = [...scanTarget(fromPlainText(sample)), ...scanPayload(fromPlainText(sample), { descriptionOverwrite: true, internalHosts: [] })];
    evaluatePolicy(rules, { tool: 'update-field', project: 'PROJ', issueType: 'Task', actorGroups: [], targetStatus: null, targetStatusCategory: null, field: 'priority', signals: signalsOf(hits) }, 'hold');
  };
  for (let i = 0; i < 300; i += 1) once(text(4000));
  const checks = [500, 2000, 8000, 32000].map((length) => {
    const times: number[] = [];
    for (let i = 0; i < 1000; i += 1) {
      const sample = text(length);
      const start = performance.now();
      once(sample);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    return { characters: length, medianMs: round(quantile(times, 0.5)), p95Ms: round(quantile(times, 0.95)) };
  });
  const chain: StoredEntry[] = [];
  for (let i = 1; i <= 100_000; i += 1) {
    chain.push(sealEntry(chain.at(-1) ?? null, { ts: i, event: 'decision', actor: 'acc-1', approver: null, agentLabel: 'Bot', tool: 'add-comment', target: { project: 'PROJ', issue: 'PROJ-1' }, decision: 'cleared', enforced: true, ruleId: 'default-08', requestId: null, payloadHash: 'a'.repeat(64), refSeq: null, detail: { signals: [] } }));
  }
  const verify = [1000, 10_000, 100_000].map((n) => {
    const part = chain.slice(0, n);
    const times = Array.from({ length: 11 }, () => { const s = performance.now(); verifyChain(part); return performance.now() - s; }).sort((a, b) => a - b);
    return { entries: n, medianMs: Math.round(quantile(times, 0.5)) };
  });
  save('e6-cost', { cpu: cpus()[0]?.model.trim(), node: process.version, checks, verify });
});
