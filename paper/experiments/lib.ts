import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RESULTS = join(import.meta.dirname, 'results');

export function save(name: string, data: unknown): void {
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`);
}

/** mulberry32: a small seeded generator, so every run gives the same numbers. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A proportion with its Wilson 95% interval, in percent to one decimal. */
export function share(k: number, n: number): { k: number; n: number; pct: number; low: number; high: number } {
  const z = 1.959964;
  const p = n === 0 ? 0 : k / n;
  const d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  const r = (x: number): number => Math.round(x * 1000) / 10;
  return { k, n, pct: r(p), low: r(Math.max(0, mid - half)), high: r(Math.min(1, mid + half)) };
}

export const quantile = (sorted: readonly number[], q: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? NaN;

/** Lets every pending promise callback run before continuing. */
export const drain = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
