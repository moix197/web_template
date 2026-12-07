import type { Clock, RateLimitDeps, RateLimitPolicy, RateLimitResult, RateLimitStore } from "./types";
import { RateLimitPolicyError } from "./types";
import { createMemoryStore } from "./stores/memoryStore";
import { createRedisStore } from "./stores/redisStore";
import { getDurableRateLimitStore, unavailableDurableStore } from "./durableStore";
import { fixedWindowStrategy } from "./strategies/fixedWindow";
import { slidingWindowStrategy } from "./strategies/slidingWindow";
import { tokenBucketStrategy } from "./strategies/tokenBucket";
import { getLogger } from "./logger";
import { composeKey } from "./composeKey";
import { RateLimitError } from "./errors";
import { getRedisConnection, isRedisHealthy as defaultIsRedisHealthy } from "@moix197/queue/server";
import { tryGetRequestContext } from "@moix197/next-server";

// Singleton fallback (memory) store — one instance per process.
const defaultMemoryStore: RateLimitStore = createMemoryStore();
const defaultClock: Clock = { now: () => Date.now() };

// Cached health-check state — avoids a PING round-trip on every request.
// Reset between test runs via deps.clock (clock-based invalidation).
const healthCache: { healthyUntil: number; healthy: boolean } = {
  healthyUntil: 0,
  healthy: false,
};

const HEALTH_CACHE_TTL_MS = 5_000;

/** Exported ONLY for testing via __resetHealthCache — not on the server barrel. */
export function __resetHealthCache(): void {
  healthCache.healthyUntil = 0;
  healthCache.healthy = false;
}

function isEnabled(): boolean {
  return process.env.RATE_LIMIT_ENABLED !== "false";
}

/**
 * Store used when Redis is unavailable: per-process memory for ordinary
 * policies; for `durable` ones the registered durable store, or a store that
 * always throws (fail closed: a durable limit never degrades to per-process).
 */
function resolveFallbackStore(policy: RateLimitPolicy, deps?: RateLimitDeps): RateLimitStore {
  if (!policy.durable) return defaultMemoryStore;
  if (policy.strategy !== "fixed-window") {
    throw new RateLimitPolicyError(`durable: only the fixed-window strategy is supported (got ${policy.strategy})`);
  }
  return deps?.durableStore ?? getDurableRateLimitStore() ?? unavailableDurableStore;
}

async function resolveStore(policy: RateLimitPolicy, deps?: RateLimitDeps): Promise<RateLimitStore> {
  // 1. Caller-injected store wins (preserves existing DI path).
  if (deps?.store) return deps.store;
  const fallback = resolveFallbackStore(policy, deps);

  // 2. Resolve health-check dependencies (injectable for tests).
  const getRedis = deps?.getRedis ?? getRedisConnection;
  const checkHealth = deps?.isRedisHealthy ?? defaultIsRedisHealthy;
  const clock = deps?.clock ?? defaultClock;

  // 3. Cached health check — one actual PING per 5 s window.
  const now = clock.now();
  if (now >= healthCache.healthyUntil) {
    healthCache.healthy = await checkHealth();
    healthCache.healthyUntil = now + HEALTH_CACHE_TTL_MS;
  }

  // 4. If unhealthy, skip Redis entirely — return the fallback.
  if (!healthCache.healthy) return fallback;

  // 5. Return a Redis store that itself falls through to the fallback on EVAL errors.
  return createRedisStore({ getRedis, isHealthy: checkHealth, fallback });
}

function resolveClock(deps?: RateLimitDeps): Clock {
  return deps?.clock ?? defaultClock;
}

async function dispatchStrategy(
  store: RateLimitStore,
  policy: RateLimitPolicy,
  key: string,
  clock: Clock
): Promise<{ count: number; resetAt: number }> {
  if (policy.strategy === "fixed-window") {
    return fixedWindowStrategy(store, key, policy.windowMs, clock);
  }
  if (policy.strategy === "sliding-window") {
    return slidingWindowStrategy(store, policy, key, clock);
  }
  if (policy.strategy === "token-bucket") {
    if (policy.rate < 1) {
      throw new RateLimitPolicyError(`token-bucket: rate must be >= 1 (got ${policy.rate})`);
    }
    return tokenBucketStrategy(store, policy, key, clock);
  }
  throw new Error(`Rate limit strategy "${(policy as RateLimitPolicy).strategy}" is not yet implemented.`);
}

function buildResult(
  count: number,
  policy: RateLimitPolicy,
  resetAt: number,
  clock: Clock
): RateLimitResult {
  const remaining = Math.max(0, policy.limit - count);
  const allowed = count <= policy.limit;
  const retryAfter = allowed ? 0 : Math.ceil((resetAt - clock.now()) / 1000);
  return { allowed, limit: policy.limit, remaining, resetAt, retryAfter };
}

function resolveKey(req: Request, policy: RateLimitPolicy): string {
  if (policy.key) {
    return composeKey(policy, [policy.key]);
  }
  if (policy.keyBy && policy.keyBy.length > 0) {
    const parts = policy.keyBy.map((dimension) => {
      if (dimension === "route") {
        return new URL(req.url).pathname;
      }
      if (dimension === "ip") {
        return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
      }
      if (dimension === "userTenantId") {
        const ctx = tryGetRequestContext();
        return ctx?.userTenant?._id?.toString() ?? "unknown";
      }
      if (dimension === "tenantId") {
        const ctx = tryGetRequestContext();
        const tid = ctx?.userTenant?.tenantId;
        if (tid && typeof tid === "object" && "_id" in tid) return tid._id.toString();
        return tid?.toString() ?? "unknown";
      }
      throw new Error(
        `Rate limit keyBy dimension "${dimension}" is not supported. ` +
        `Valid dimensions: "ip", "route", "userTenantId", "tenantId".`
      );
    });
    return composeKey(policy, parts);
  }
  // Default: single global bucket for the route (degenerate single-bucket).
  return composeKey(policy, [new URL(req.url).pathname]);
}

/**
 * Core rate-limiting entry point. Called by `rateLimitMiddleware.before`.
 *
 * Returns a `RateLimitResult` on success. In enforce mode (`observe` falsy),
 * throws `RateLimitError` when the limit is exceeded. In observe mode,
 * logs the would-be rejection and returns `allowed: true`.
 *
 * First line: `RATE_LIMIT_ENABLED=false` short-circuits before any store
 * access — no memory allocation, no Redis round-trip.
 */
export async function rateLimit(
  req: Request,
  policy: RateLimitPolicy,
  deps?: RateLimitDeps
): Promise<RateLimitResult> {
  if (!isEnabled()) return { allowed: true, limit: policy.limit, remaining: policy.limit, resetAt: 0, retryAfter: 0 };
  const clock = resolveClock(deps);
  const store = await resolveStore(policy, deps);
  const key = resolveKey(req, policy);
  const { count, resetAt } = await dispatchStrategy(store, policy, key, clock);
  const result = buildResult(count, policy, resetAt, clock);
  if (!result.allowed) {
    const logger = deps?.logger ?? await getLogger();
    logger.warn("rate limit exceeded", { key, limit: result.limit, remaining: result.remaining, resetAt: result.resetAt, requestId: deps?.getRequestId?.() });
    if (policy.observe) return { ...result, allowed: true };
    throw new RateLimitError({ limit: result.limit, remaining: result.remaining, resetAt: result.resetAt, retryAfter: result.retryAfter });
  }
  return result;
}
