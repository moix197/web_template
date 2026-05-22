import type { Clock, RateLimitDeps, RateLimitPolicy, RateLimitResult, RateLimitStore } from "./types.js";
import { createMemoryStore } from "./stores/memoryStore.js";
import { fixedWindowStrategy } from "./strategies/fixedWindow.js";
import { createLogger } from "./logger.js";
import { composeKey } from "./composeKey.js";
import { RateLimitError } from "./errors.js";

// Singleton fallback store — shared across calls that do not inject deps.store.
const defaultStore: RateLimitStore = createMemoryStore();
const defaultClock: Clock = { now: () => Date.now() };

function isEnabled(): boolean {
  return process.env.RATE_LIMIT_ENABLED !== "false";
}

function resolveStore(deps?: RateLimitDeps): RateLimitStore {
  // Phase 2: memory only. Phase 3 expands to Redis-first chain.
  return deps?.store ?? defaultStore;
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
      throw new Error(
        `Rate limit keyBy dimension "${dimension}" requires auth context not available in Phase 2. ` +
        `Use policy.key for an explicit bucket key, or defer to a phase that populates ctx.`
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
  const store = resolveStore(deps);
  const key = resolveKey(req, policy);
  const { count, resetAt } = await dispatchStrategy(store, policy, key, clock);
  const result = buildResult(count, policy, resetAt, clock);
  if (!result.allowed) {
    const logger = deps?.logger ?? createLogger();
    logger.warn("rate limit exceeded", { key, limit: result.limit, remaining: result.remaining, resetAt: result.resetAt });
    if (policy.observe) return { ...result, allowed: true };
    throw new RateLimitError({ limit: result.limit, remaining: result.remaining, resetAt: result.resetAt, retryAfter: result.retryAfter });
  }
  return result;
}
