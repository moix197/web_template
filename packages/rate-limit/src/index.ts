// Client-safe barrel — exports ONLY types and the pure composeKey helper.
// No Node builtins, no process.*, no fs — safe for browser/edge bundlers.

export type {
  RateLimitPolicy,
  RateLimitPolicyBase,
  NoIpFallback,
  RateLimitResult,
  RateLimitStore,
  Clock,
  RateLimitLogger,
  RateLimitDeps,
  WebhookSource,
  WebhookRateLimitConfig,
  RateLimitPolicyOrOptOut,
} from "./types";

export { composeKey } from "./composeKey";
