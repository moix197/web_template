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
