import type { RateLimitPolicy } from "./types";

/**
 * Sanitizes a single key part:
 * - Strips null bytes (prevents injection)
 * - URL-encodes `%` and then colons, so neither a colon nor a literal "%3A"
 *   can collide with a different multi-part combination
 * - Replaces empty strings with "_" to preserve positional meaning
 */
function sanitizePart(part: string): string {
  const stripped = part.replace(/\x00/g, "");
  const encoded = stripped.replace(/%/g, "%25").replace(/:/g, "%3A");
  return encoded.length > 0 ? encoded : "_";
}

/**
 * Composes a canonical Redis key for a rate-limit bucket.
 *
 * Format: `rl:v1:<strategy>:<prefix>:<parts-joined-by-":">`
 *
 * Parts are sanitized so that a colon-containing value in one position
 * cannot collide with a different multi-part combination.
 */
export function composeKey(
  policy: Pick<RateLimitPolicy, "strategy" | "prefix">,
  parts: string[]
): string {
  const prefix = policy.prefix ?? "default";
  const sanitizedParts = parts.map(sanitizePart);
  return `rl:v1:${policy.strategy}:${prefix}:${sanitizedParts.join(":")}`;
}
