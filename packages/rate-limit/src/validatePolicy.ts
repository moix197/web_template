import type { RateLimitPolicy } from "./types";
import { RateLimitPolicyError } from "./types";

/**
 * Throws `RateLimitPolicyError` for a policy combination that can never
 * work. Called when a route's policy is resolved (route module load) and at
 * the start of every `rateLimit()` call, so a bad policy fails on its first
 * use instead of only when a request with no client IP happens to hit it.
 */
export function assertValidRateLimitPolicy(policy: RateLimitPolicy): void {
  if (policy.strategy === "token-bucket" && policy.noIpFallback?.siteWideLimit) {
    throw new RateLimitPolicyError("noIpFallback.siteWideLimit is not supported for token-bucket policies");
  }
}
