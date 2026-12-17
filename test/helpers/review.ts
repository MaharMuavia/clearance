import { reviewHash } from '../../src/domain/requests/binding';
import type { World } from './memory-stores';

/** What a freshly loaded approval page shows for a request: the fingerprint it sends back on approve. */
export function seenNow(w: World, requestId: string): string {
  const request = w.requests.get(requestId);
  // A page for a request that does not exist shows nothing; any fingerprint will do.
  if (request === undefined) return '0'.repeat(64);
  return reviewHash(request);
}
