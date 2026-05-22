import type { Clock, RateLimitPolicy } from "../types.js";
import { getRedisConnection, isRedisHealthy } from "@moix197/queue/server";
import { parseEvalResult } from "../stores/redisStore.js";
import { computeResetAt, evictExpiredTimestamps } from "./shared.js";

/**
 * Sliding-window rate-limit strategy using Redis sorted sets (atomic Lua EVAL).
 *
 * Design choice — direct Redis resolution (not via RateLimitStore):
 * The `RateLimitStore` interface is counter-based (`get`/`increment`).
 * Sliding-window needs sorted-set ops (ZADD/ZREMRANGEBYSCORE/ZCARD/PEXPIRE)
 * that cannot be expressed through that contract without breaking Phase 2–3's
 * clean DI. Instead, this strategy calls `getRedisConnection()` and
 * `isRedisHealthy()` directly from `@moix197/queue/server` — the same pattern
 * used internally by `redisStore.ts` — and fails open to an in-process
 * `Map<key, number[]>` on any error (sync throw, async reject, or bad result).
 *
 * Memory fallback limitation: per-instance only. In multi-instance deployments
 * limits are not globally enforced during Redis downtime (intentional degraded
 * behavior — documented in README).
 *
 * Clock skew: instances within ±1 second drift produce correct limits.
 * Beyond that, boundary requests may admit slightly more than `limit` —
 * documented in README.
 */

/** Atomic sorted-set sliding window: ZADD + ZREMRANGEBYSCORE + ZCARD + PEXPIRE. */
const SLIDING_WINDOW_LUA = `
local key    = KEYS[1]
local now    = tonumber(ARGV[1])
local win    = tonumber(ARGV[2])
local member = ARGV[3]
local cutoff = now - win
redis.call('ZADD', key, now, member)
redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local count = redis.call('ZCARD', key)
redis.call('PEXPIRE', key, win)
return {count, now + win}
`;

/** Per-process timestamp store for the memory fallback path. */
const memoryTimestamps = new Map<string, number[]>();

export interface SlidingWindowResult {
  count: number;
  resetAt: number;
}

export async function slidingWindowStrategy(
  _store: unknown,
  policy: RateLimitPolicy,
  key: string,
  clock: Clock
): Promise<SlidingWindowResult> {
  const now = clock.now();
  const { windowMs } = policy as { windowMs: number };

  // --- Redis path ---
  try {
    if (!(await isRedisHealthy())) throw new Error("Redis unhealthy");
    const redis = getRedisConnection();
    const member = `${now}-${crypto.randomUUID()}`;
    const raw = await (redis as any).eval(
      SLIDING_WINDOW_LUA, 1, key, String(now), String(windowMs), member
    );
    const parsed = parseEvalResult(raw);
    if (!parsed) throw new Error("Unexpected EVAL result");
    return { count: parsed.count, resetAt: parsed.expiresAt };
  } catch {
    // --- Memory fallback (fail-open) ---
    const existing = memoryTimestamps.get(key) ?? [];
    const alive = evictExpiredTimestamps(existing, now, windowMs);
    alive.push(now);
    memoryTimestamps.set(key, alive);
    return { count: alive.length, resetAt: computeResetAt(now, windowMs) };
  }
}
