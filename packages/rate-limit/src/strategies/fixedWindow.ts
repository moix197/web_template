import type { Clock, RateLimitStore } from "../types.js";

export interface BucketResult {
  count: number;
  resetAt: number;
}

/**
 * Computes the current fixed-window bucket boundaries.
 * bucketStart = floor(now / windowMs) * windowMs
 * resetAt     = bucketStart + windowMs
 */
export function computeBucket(
  now: number,
  windowMs: number
): { bucketStart: number; resetAt: number } {
  const bucketStart = Math.floor(now / windowMs) * windowMs;
  return { bucketStart, resetAt: bucketStart + windowMs };
}

/**
 * Executes a single fixed-window increment and returns the updated count
 * and the window's reset timestamp (ms since epoch).
 *
 * The bucket key is `${key}:${bucketStart}` so counters auto-expire as
 * the wall clock advances past window boundaries.
 */
export async function fixedWindowStrategy(
  store: RateLimitStore,
  key: string,
  windowMs: number,
  clock: Clock
): Promise<BucketResult> {
  const now = clock.now();
  const { bucketStart, resetAt } = computeBucket(now, windowMs);
  const bucketKey = `${key}:${bucketStart}`;
  const { count } = await store.increment(bucketKey, windowMs);
  return { count, resetAt };
}
