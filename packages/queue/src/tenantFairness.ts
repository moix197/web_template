import type Redis from "ioredis";
import { isInlineQueueDriver } from "./driver";
import { getRedisConnection } from "./connection";

// ============================================================================
// Tenant Fairness — Per-Tenant Slot Acquisition
// ============================================================================
//
// Prevents one burst tenant from starving others in a shared queue.
// Each tenant is allowed at most `maxConcurrentPerTenant` concurrent
// jobs. Slot state is stored in Redis with a TTL so crash recovery is
// automatic (slot auto-releases after ttlSeconds).
//
// IMPORTANT: Both acquire and release use Lua scripts so the check-and-mutate
// is atomic. A plain INCR/check/DECR has a TOCTOU race where two workers
// can both pass the check and both proceed.

// Atomically: GET current count; if >= max return 0; else INCR + EXPIRE + return 1
const ACQUIRE_SLOT_LUA = `
local key = KEYS[1]
local max = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local current = tonumber(redis.call('GET', key) or '0')
if current >= max then
  return 0
end
redis.call('INCR', key)
redis.call('EXPIRE', key, ttl)
return 1
`;

// Atomically: DECR, but floor at 0 to prevent negative counts
const RELEASE_SLOT_LUA = `
local key = KEYS[1]
local current = tonumber(redis.call('GET', key) or '0')
if current <= 0 then
  redis.call('SET', key, '0')
  return 0
end
return redis.call('DECR', key)
`;

/**
 * Redis client for tenant fairness, or null when QUEUE_DRIVER=inline.
 * Inline jobs run in-process per request, so there is no shared slot to
 * coordinate: acquire/release treat a null client as "always allowed".
 */
export function getTenantFairnessRedis(): Redis | null {
    return isInlineQueueDriver() ? null : getRedisConnection();
}

export function getTenantSlotKey(queueName: string, tenantId: string): string {
    return `${queueName}:active:${tenantId}`;
}

/**
 * Attempt to acquire a processing slot for the given tenant.
 * Returns true if the slot was acquired (proceed with job),
 * false if the tenant is already at max concurrency (delay the job).
 */
export async function acquireTenantSlot(
    redis: Redis | null,
    queueName: string,
    tenantId: string,
    maxConcurrent: number,
    ttlSeconds: number,
): Promise<boolean> {
    if (!redis) return true;
    const key = getTenantSlotKey(queueName, tenantId);
    const result = await (redis as any).eval(
        ACQUIRE_SLOT_LUA,
        1,
        key,
        String(maxConcurrent),
        String(ttlSeconds),
    );
    return result === 1;
}

/**
 * Release the processing slot for the given tenant.
 * Must be called in a finally block after job processing completes or fails.
 */
export async function releaseTenantSlot(
    redis: Redis | null,
    queueName: string,
    tenantId: string,
): Promise<void> {
    if (!redis) return;
    const key = getTenantSlotKey(queueName, tenantId);
    await (redis as any).eval(RELEASE_SLOT_LUA, 1, key);
}
