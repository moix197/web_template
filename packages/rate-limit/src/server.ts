// Backend barrel — extends the client-safe barrel with Node-dependent exports.
// NEVER import this file in client components or edge runtimes.
// Later phases (2–7) will add: rateLimit, rateLimitMiddleware, createMemoryStore,
// createRedisStore, RateLimitError, strategy helpers, rateLimitWebhook, extractIp.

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

export { composeKey } from "./composeKey.js";
export { createLogger } from "./logger.js";
