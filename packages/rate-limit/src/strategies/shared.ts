/**
 * Shared helpers for time-based rate-limit strategies.
 * Extracted from slidingWindow.ts because that file exceeded 80 lines.
 */

/**
 * Returns the absolute expiry timestamp for a sliding window:
 * the current moment plus the full window duration.
 */
export function computeResetAt(now: number, windowMs: number): number {
  return now + windowMs;
}

/**
 * Filters out timestamps that fall outside the current sliding window.
 * Retains only entries where `timestamp > now - windowMs` (exclusive cutoff).
 */
export function evictExpiredTimestamps(
  timestamps: number[],
  now: number,
  windowMs: number
): number[] {
  const cutoff = now - windowMs;
  return timestamps.filter((t) => t > cutoff);
}

/**
 * Maps token-bucket consume result onto `{ count, resetAt }` for `buildResult`.
 *
 * When allowed:
 *   count   = burst - tokensAfter  (tokens consumed, so remaining = tokensAfter)
 *   resetAt = now + ceil((burst - tokensAfter) / rate * 1000)  (ms until full)
 *
 * When denied (0 tokens available):
 *   count   = burst + 1  (forces count > policy.limit → allowed = false)
 *   resetAt = now + ceil(1 / rate * 1000)  (ms until next single token)
 */
export function buildTokenResult(
  allowed: boolean,
  tokensAfter: number,
  burst: number,
  rate: number,
  now: number
): { count: number; resetAt: number } {
  if (!allowed) {
    return { count: burst + 1, resetAt: now + Math.ceil((1 / rate) * 1000) };
  }
  const count = burst - tokensAfter;
  const msUntilFull = tokensAfter >= burst ? 0 : Math.ceil((burst - tokensAfter) / rate * 1000);
  return { count, resetAt: now + msUntilFull };
}
