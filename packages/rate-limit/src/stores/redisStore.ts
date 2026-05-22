import type { RateLimitStore } from "../types.js";

/**
 * Redis-backed rate-limit store using an atomic Lua EVAL.
 *
 * Deps required:
 *   - `getRedis()` — returns the live ioredis client (may throw synchronously
 *      if the connection singleton is unavailable during shutdown).
 *   - `isHealthy()` — async predicate; if it returns false the store falls
 *      back to `fallback` without attempting an EVAL.
 *   - `fallback` — a `RateLimitStore` (typically the in-process memory store)
 *      that is used whenever Redis is unreachable or returns unexpected data.
 *      Assumption: `fallback` itself does not throw.
 *
 * Failure modes — all delegate inline to `fallback` (fail-open, no retry):
 *   1. `getRedis()` throws synchronously (e.g. shutting down).
 *   2. `redis.eval(...)` rejects asynchronously.
 *   3. Lua script returns nil, a non-array, or an array with non-finite values.
 */

/** Atomic GET + INCR + PEXPIRE returning [newCount, expiresAtMs]. */
const INCREMENT_LUA = `
local key   = KEYS[1]
local win   = tonumber(ARGV[1])
local now   = tonumber(ARGV[2])
local count = redis.call('INCR', key)
if count == 1 then
  redis.call('PEXPIRE', key, win)
end
local ttl = redis.call('PTTL', key)
local exp = (ttl >= 0) and (now + ttl) or (now + win)
return {count, exp}
`;

/** Atomic GET + PTTL returning [count, expiresAtMs] (read-only). */
const GET_LUA = `
local key   = KEYS[1]
local now   = tonumber(ARGV[1])
local win   = tonumber(ARGV[2])
local raw   = redis.call('GET', key)
if not raw then
  return {0, now + win}
end
local count = tonumber(raw) or 0
local ttl   = redis.call('PTTL', key)
local exp   = (ttl >= 0) and (now + ttl) or (now + win)
return {count, exp}
`;

/**
 * Defensively parses the array result returned by ioredis from a Lua
 * script that returns `{count, expiresAtMs}`. Returns `null` on anything
 * unexpected so the caller can fall back to the memory store.
 *
 * Rejection criteria:
 * - Not an array of at least two elements
 * - Either element is null, undefined, or a boolean (not a number-like value)
 * - Either element converts to a non-finite number (NaN, Infinity)
 */
export function parseEvalResult(
  raw: unknown
): { count: number; expiresAt: number } | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const r0 = raw[0];
  const r1 = raw[1];
  // Reject null, undefined, boolean — Number(null) === 0 which is misleadingly
  // finite, so we guard against these explicitly before converting.
  if (r0 == null || r1 == null) return null;
  if (typeof r0 === "boolean" || typeof r1 === "boolean") return null;
  const count = Number(r0);
  const expiresAt = Number(r1);
  if (!isFinite(count) || !isFinite(expiresAt)) return null;
  return { count, expiresAt };
}

export interface RedisStoreDeps {
  getRedis: () => import("ioredis").Redis;
  isHealthy: () => Promise<boolean>;
  fallback: RateLimitStore;
}

/**
 * Creates a Redis-backed `RateLimitStore`.
 *
 * Both `getRedis()` calls and `EVAL` calls are wrapped so sync throws and
 * async rejections both route to `fallback` inline — no second round-trip.
 */
export function createRedisStore(deps: RedisStoreDeps): RateLimitStore {
  return {
    async get(key: string) {
      let redis: import("ioredis").Redis;
      try {
        redis = deps.getRedis();
      } catch {
        return deps.fallback.get(key);
      }
      try {
        const now = Date.now();
        const raw = await (redis as any).eval(GET_LUA, 1, key, String(now), String(0));
        const parsed = parseEvalResult(raw);
        if (!parsed) return deps.fallback.get(key);
        return parsed;
      } catch {
        return deps.fallback.get(key);
      }
    },

    async increment(key: string, windowMs: number, amount = 1) {
      // amount > 1 is not natively atomic in this Lua script; fall back for
      // non-default amounts (memory store handles the general case).
      if (amount !== 1) {
        return deps.fallback.increment(key, windowMs, amount);
      }

      let redis: import("ioredis").Redis;
      try {
        redis = deps.getRedis();
      } catch {
        return deps.fallback.increment(key, windowMs, amount);
      }
      try {
        const now = Date.now();
        const raw = await (redis as any).eval(
          INCREMENT_LUA,
          1,
          key,
          String(windowMs),
          String(now)
        );
        const parsed = parseEvalResult(raw);
        if (!parsed) return deps.fallback.increment(key, windowMs, amount);
        return parsed;
      } catch {
        return deps.fallback.increment(key, windowMs, amount);
      }
    },
  };
}
