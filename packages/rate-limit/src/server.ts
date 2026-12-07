// Backend barrel — extends the client-safe barrel with Node-dependent exports.
// NEVER import this file in client components or edge runtimes.

export type {
  RateLimitPolicy,
  RateLimitPolicyBase,
  NoIpFallback,
  RateLimitResult,
  RateLimitStore,
  Clock,
  RateLimitLogger,
  RateLimitDeps,
  RedisEvalClient,
  WebhookSource,
  WebhookRateLimitConfig,
  RateLimitPolicyOrOptOut,
} from "./types";
export { RateLimitPolicyError, DEFAULT_RATE_LIMIT_POLICY } from "./types";

export { composeKey } from "./composeKey";
export { createLogger } from "./logger";

// Phase 2 exports
export { rateLimit } from "./rateLimit";
export { rateLimitMiddleware } from "./middleware/rateLimitMiddleware";
export { createMemoryStore } from "./stores/memoryStore";
export { RateLimitError } from "./errors";
export { fixedWindowStrategy } from "./strategies/fixedWindow";

// Phase 3 exports
export { createRedisStore } from "./stores/redisStore";

// Phase 4 exports
export { slidingWindowStrategy } from "./strategies/slidingWindow";

// Phase 5 exports
export { tokenBucketStrategy } from "./strategies/tokenBucket";

// Phase 6 exports
export { extractIp, clientIpKey, ipRateLimitKey } from "./extractIp";
export { checkClientIpConfiguration, describeClientIpConfigProblem } from "./clientIpDiagnostics";
export { rateLimitWebhook, WEBHOOK_CONFIGS } from "./webhookHelper";

// Durable (cross-instance) store registry for `durable: true` policies
export {
  setDurableRateLimitStore,
  getDurableRateLimitStore,
  RateLimitStoreUnavailableError,
} from "./durableStore";

// Phase 7 (global-rate-limit-defaults) exports
export { resolveRateLimitPolicy } from "./resolvePolicy";
