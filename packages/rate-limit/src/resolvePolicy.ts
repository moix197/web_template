import { DEFAULT_RATE_LIMIT_POLICY } from "./types";
import type { RateLimitPolicy, RateLimitPolicyOrOptOut } from "./types";

/**
 * Resolves the effective rate-limit policy for a route.
 *
 * Resolution order:
 *   1. `false`    → opt-out sentinel; no rate-limiting applied
 *   2. explicit `RateLimitPolicy` → used as-is (per-route override)
 *   3. `undefined` (absent)       → `DEFAULT_RATE_LIMIT_POLICY` injected
 *
 * This is a pure function — no side effects, no imports of runtime state.
 * It is extracted here so that `buildExtraModules` in `customApiHandler`
 * can be tested without spinning up the Next.js request pipeline.
 */
export function resolveRateLimitPolicy(
  rl?: RateLimitPolicy | false
): RateLimitPolicyOrOptOut {
  if (rl === false) {
    return false;
  }
  return rl ?? DEFAULT_RATE_LIMIT_POLICY;
}
