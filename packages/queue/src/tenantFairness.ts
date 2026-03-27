import type Redis from "ioredis";

// ============================================================================
// Tenant Fairness — Per-Tenant Slot Acquisition
// ============================================================================
//
// Prevents one burst tenant from starving others in the shared AI_PIPELINE
// queue. Each tenant is allowed at most `maxConcurrentPerTenant` concurrent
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

export function getTenantSlotKey(queueName: string, tenantId: string): string {
    return `${queueName}:active:${tenantId}`;
}

/**
 * Attempt to acquire a processing slot for the given tenant.
 * Returns true if the slot was acquired (proceed with job),
 * false if the tenant is already at max concurrency (delay the job).
 */
export async function acquireTenantSlot(
    redis: Redis,
    queueName: string,
    tenantId: string,
    maxConcurrent: number,
    ttlSeconds: number,
): Promise<boolean> {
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
    redis: Redis,
    queueName: string,
    tenantId: string,
): Promise<void> {
    const key = getTenantSlotKey(queueName, tenantId);
    await (redis as any).eval(RELEASE_SLOT_LUA, 1, key);
}
