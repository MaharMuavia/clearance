import { z } from 'zod';

/**
 * A checkpoint is the chain head at a moment in time: {seq, hash, ts}.
 *
 * The hash chain proves that stored rows have not been edited. It cannot prove that the whole
 * chain was not regenerated, because whoever can rewrite every row can recompute every hash.
 * A checkpoint that an admin downloaded and kept outside the app closes that gap: if the entry
 * now stored at `seq` has a different hash, the chain was rewritten after the checkpoint.
 */

export const checkpointSchema = z.object({
  seq: z.number().int().min(1),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  ts: z.number().int().min(0),
});

export type Checkpoint = z.infer<typeof checkpointSchema>;

export function parseCheckpoint(value: unknown): Checkpoint | null {
  const parsed = checkpointSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * @param storedHashAtSeq the hash of the entry currently stored at `checkpoint.seq`, or null
 *   when the ledger has no entry with that seq.
 */
export function compareCheckpoint(
  checkpoint: Checkpoint,
  storedHashAtSeq: string | null,
): 'match' | 'mismatch' | 'missing' {
  if (storedHashAtSeq === null) return 'missing';
  return storedHashAtSeq === checkpoint.hash ? 'match' : 'mismatch';
}
