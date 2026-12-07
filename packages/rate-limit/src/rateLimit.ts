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
import type { IdLike } from "@moix197/helpers/src/types/dataTypes";
import type { PopulatedTenant } from "@moix197/helpers/src/types/membershipTypes";
import { createHash } from "node:crypto";
import { extractIp, ipRateLimitKey } from "./extractIp";
import { noteResolvedClientIp } from "./clientIpDiagnostics";
import { assertValidRateLimitPolicy } from "./validatePolicy";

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

let warnedMissingClientIp = false;

/** Exported ONLY for testing — not on the server barrel. */
export function __resetMissingIpWarning(): void {
  warnedMissingClientIp = false;
}

// Key parts outside this shape (or longer) are hashed, so a client-supplied
// value (header, path) can never make a bucket key attacker-sized.
const SAFE_KEY_PART = /^[A-Za-z0-9._:\/@-]{1,128}$/;

function boundKeyPart(part: string): string {
  if (SAFE_KEY_PART.test(part)) return part;
  // "#" is outside SAFE_KEY_PART, so a hashed part never equals a literal one.
  return `#${createHash("sha256").update(part).digest("hex")}`;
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
  if (policy.durable && policy.pinDurableStore && fallback !== unavailableDurableStore) return fallback;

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

// Literal parts for no-IP fallbacks; neither can equal an IP limiter key.
const NO_IP_SHARED_PART = "no-ip";
// `byUser` keys by the tenant membership (userTenantId), not the global user.
const USER_TENANT_PART_PREFIX = "userTenant/";

/**
 * Authenticated membership id (userTenantId) from the request context (set
 * by `authMiddleware`), if any. Null for unauthenticated requests and for
 * authenticated ones without tenant context.
 */
function authenticatedUserTenantId(): string | null {
  const ctx = tryGetRequestContext();
  const id = ctx?.userTenantId ?? ctx?.userTenant?._id?.toString();
  return typeof id === "string" && id.length > 0 ? id : null;
}

/**
 * The "ip" key part: the client's limiter key (IPv6 by /64), else the
 * policy's `noIpFallback` (authenticated membership, then the site-wide bucket),
 * else null (skip).
 */
function resolveIpPart(ip: string | null, policy: RateLimitPolicy): { part: string; shared: boolean } | null {
  if (ip !== null) return { part: ipRateLimitKey(ip), shared: false };
  const fallback = policy.noIpFallback;
  const userTenantId = fallback?.byUser ? authenticatedUserTenantId() : null;
  if (userTenantId) return { part: `${USER_TENANT_PART_PREFIX}${userTenantId}`, shared: false };
  if (fallback?.siteWideLimit) return { part: NO_IP_SHARED_PART, shared: true };
  return null;
}

function isPopulatedTenant(tid: PopulatedTenant | IdLike): tid is PopulatedTenant {
  return typeof tid === "object" && "_id" in tid;
}

/** One `keyBy` part other than "ip". */
function resolveKeyPart(req: Request, dimension: string): string {
  if (dimension === "route") {
    return new URL(req.url).pathname;
  }
  if (dimension === "userTenantId") {
    const ctx = tryGetRequestContext();
    return ctx?.userTenant?._id?.toString() ?? "unknown";
  }
  if (dimension === "tenantId") {
    const ctx = tryGetRequestContext();
    // Typed as populated (authMiddleware's default `populate`); a route that
    // overrides `AuthConfig.populate` leaves the raw id, so accept both.
    const tid: PopulatedTenant | IdLike | undefined = ctx?.userTenant?.tenantId;
    if (tid && isPopulatedTenant(tid)) return tid._id.toString();
    return tid?.toString() ?? "unknown";
  }
  throw new Error(
    `Rate limit keyBy dimension "${dimension}" is not supported. ` +
    `Valid dimensions: "ip", "route", "userTenantId", "tenantId".`
  );
}

interface ResolvedBucket {
  key: string;
  /** Policy to count with: `limit` replaced by `siteWideLimit` for the shared no-IP bucket. */
  policy: RateLimitPolicy;
  /** Full client IP (for diagnostics), when the policy is IP-keyed and one was found. */
  ip: string | null;
  /** IP-keyed policy without a client IP (counted via `noIpFallback`). */
  missingIp: boolean;
}

// Token-bucket + siteWideLimit is rejected up front by assertValidRateLimitPolicy.
function sharedNoIpPolicy(policy: RateLimitPolicy): RateLimitPolicy {
  return { ...policy, limit: policy.noIpFallback?.siteWideLimit ?? policy.limit };
}

/**
 * Bucket for the request, or null when a `keyBy: ["ip"]` policy has no
 * valid client IP and no applicable `noIpFallback`: the caller then skips
 * the limit instead of putting every such request in one shared bucket.
 */
function resolveBucket(req: Request, policy: RateLimitPolicy): ResolvedBucket | null {
  const fixed = { policy, ip: null, missingIp: false };
  if (policy.key) {
    return { ...fixed, key: composeKey(policy, [boundKeyPart(policy.key)]) };
  }
  if (!policy.keyBy || policy.keyBy.length === 0) {
    // Default: single global bucket for the route (degenerate single-bucket).
    return { ...fixed, key: composeKey(policy, [boundKeyPart(new URL(req.url).pathname)]) };
  }
  const usesIp = policy.keyBy.includes("ip");
  const ip = usesIp ? extractIp(req) : null;
  const ipPart = usesIp ? resolveIpPart(ip, policy) : null;
  if (usesIp && ipPart === null) return null;
  const parts = policy.keyBy.map((dimension) =>
    dimension === "ip" ? ipPart?.part ?? "" : resolveKeyPart(req, dimension));
  return {
    key: composeKey(policy, parts.map(boundKeyPart)),
    policy: ipPart?.shared ? sharedNoIpPolicy(policy) : policy,
    ip,
    missingIp: usesIp && ip === null,
  };
}

async function warnMissingClientIpOnce(deps?: RateLimitDeps): Promise<void> {
  if (warnedMissingClientIp) return;
  warnedMissingClientIp = true;
  const logger = deps?.logger ?? await getLogger();
  logger.warn(
    "rate limit: no valid client IP, per-IP limits are skipped (or counted per user / in a site-wide " +
    "no-IP bucket where the policy sets noIpFallback). Behind a reverse proxy set " +
    "RATE_LIMIT_TRUSTED_PROXY to its hop count and make it append X-Forwarded-For",
  );
}

async function diagnoseResolvedIp(ip: string, deps?: RateLimitDeps): Promise<void> {
  const warning = noteResolvedClientIp(ip);
  if (!warning) return;
  const logger = deps?.logger ?? await getLogger();
  logger.warn(warning);
}

function skippedResult(policy: RateLimitPolicy): RateLimitResult {
  return { allowed: true, limit: policy.limit, remaining: policy.limit, resetAt: 0, retryAfter: 0 };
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
  if (!isEnabled()) return skippedResult(policy);
  assertValidRateLimitPolicy(policy);
  const clock = resolveClock(deps);
  const store = await resolveStore(policy, deps);
  const bucket = resolveBucket(req, policy);
  if (bucket === null || bucket.missingIp) await warnMissingClientIpOnce(deps);
  if (bucket === null) return skippedResult(policy);
  if (bucket.ip !== null) await diagnoseResolvedIp(bucket.ip, deps);
  const { key } = bucket;
  const { count, resetAt } = await dispatchStrategy(store, bucket.policy, key, clock);
  const result = buildResult(count, bucket.policy, resetAt, clock);
  if (!result.allowed) {
    const logger = deps?.logger ?? await getLogger();
    logger.warn("rate limit exceeded", { key, limit: result.limit, remaining: result.remaining, resetAt: result.resetAt, requestId: deps?.getRequestId?.() });
    if (policy.observe) return { ...result, allowed: true };
    throw new RateLimitError({ limit: result.limit, remaining: result.remaining, resetAt: result.resetAt, retryAfter: result.retryAfter });
  }
  return result;
}
