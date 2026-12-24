import type { Clock, RateLimitPolicy } from "../types";
import { getRedisConnection, isRedisHealthy } from "@moix197/queue/server";
import { parseEvalResult } from "../stores/redisStore";
import { buildTokenResult } from "./shared";

/**
 * Token-bucket strategy using a Redis Hash (atomic Lua EVAL).
 * Mapping: count = burst - tokensAfterConsume; on deny count = burst + 1.
 * REQUIREMENT: policy.limit MUST equal policy.burst for `buildResult` to
 * produce correct `remaining` / `allowed` values.
 * Fails open to per-process Map on any Redis error (same as slidingWindow.ts).
 * Per-instance limitation documented in README.
 */

/** Atomic token-bucket refill + consume using a Redis Hash. */
const TOKEN_BUCKET_LUA = `
local key        = KEYS[1]
local now        = tonumber(ARGV[1])
local burst      = tonumber(ARGV[2])
local rate       = tonumber(ARGV[3])
local ttl_ms     = tonumber(ARGV[4])
local tokens     = tonumber(redis.call('HGET', key, 'tokens'))
local lastRefill = tonumber(redis.call('HGET', key, 'lastRefill'))
if not tokens or not lastRefill then
  tokens = burst
  lastRefill = now
end
local elapsed  = now - lastRefill
local refilled = math.floor(math.min(burst, tokens + elapsed * rate / 1000))
if refilled >= 1 then
  refilled = refilled - 1
  redis.call('HSET', key, 'tokens', refilled, 'lastRefill', now)
  redis.call('PEXPIRE', key, ttl_ms)
  return {1, refilled}
end
redis.call('PEXPIRE', key, ttl_ms)
return {0, refilled}
`;

/** Per-process token state for the memory fallback path. */
const memoryBuckets = new Map<string, { tokens: number; lastRefill: number }>();

export interface TokenBucketResult { count: number; resetAt: number }
export async function tokenBucketStrategy(
  _store: unknown,
  policy: RateLimitPolicy,
  key: string,
  clock: Clock
): Promise<TokenBucketResult> {
  const now = clock.now();
  // Unchecked: callers pass a token-bucket policy (rateLimit.ts narrows by strategy); the param stays
  // the full union for API compatibility, so a policy without burst/rate yields NaN here as before.
  const { burst, rate } = policy as { burst: number; rate: number };
  const ttlMs = Math.ceil((burst / rate) * 1000 * 2);

  try {
    if (!(await isRedisHealthy())) throw new Error("Redis unhealthy");
    const redis = getRedisConnection();
    const raw = await redis.eval(
      TOKEN_BUCKET_LUA, 1, key,
      String(now), String(burst), String(rate), String(ttlMs)
    );
    const parsed = parseEvalResult(raw);
    if (!parsed) throw new Error("Unexpected EVAL result");
    const { count: allowedFlag, expiresAt: tokensAfter } = parsed;
    return buildTokenResult(allowedFlag === 1, tokensAfter, burst, rate, now);
  } catch {
    // Memory fallback (fail-open)
    const bucket = memoryBuckets.get(key) ?? { tokens: burst, lastRefill: now };
    const elapsed = now - bucket.lastRefill;
    const refilled = Math.floor(Math.min(burst, bucket.tokens + elapsed * rate / 1000));
    if (refilled >= 1) {
      const tokensAfter = refilled - 1;
      memoryBuckets.set(key, { tokens: tokensAfter, lastRefill: now });
      return buildTokenResult(true, tokensAfter, burst, rate, now);
    }
    memoryBuckets.set(key, { tokens: refilled, lastRefill: bucket.lastRefill });
    return buildTokenResult(false, refilled, burst, rate, now);
  }
}
