// Backend barrel — extends the client-safe barrel with Node-dependent exports.
// NEVER import this file in client components or edge runtimes.

export type {
  RateLimitPolicy,
  RateLimitPolicyBase,
  RateLimitResult,
  RateLimitStore,
  Clock,
  RateLimitLogger,
  RateLimitDeps,
  WebhookSource,
  WebhookRateLimitConfig,
} from "./types.js";
export { RateLimitPolicyError } from "./types.js";

export { composeKey } from "./composeKey.js";
export { createLogger } from "./logger.js";

// Phase 2 exports
export { rateLimit } from "./rateLimit.js";
export { rateLimitMiddleware } from "./middleware/rateLimitMiddleware.js";
export { createMemoryStore } from "./stores/memoryStore.js";
export { RateLimitError } from "./errors.js";
export { fixedWindowStrategy } from "./strategies/fixedWindow.js";

// Phase 3 exports
export { createRedisStore } from "./stores/redisStore.js";

// Phase 4 exports
export { slidingWindowStrategy } from "./strategies/slidingWindow.js";

// Phase 5 exports
export { tokenBucketStrategy } from "./strategies/tokenBucket.js";

// Phase 6 exports
export { extractIp } from "./extractIp.js";
export { rateLimitWebhook, WEBHOOK_CONFIGS } from "./webhookHelper.js";
