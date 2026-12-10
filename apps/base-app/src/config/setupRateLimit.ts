import { setDurableRateLimitStore } from "@moix197/rate-limit/server";
import { createMongoRateLimitStore } from "@moix197/db/server";
import { getSystemTenantId } from "@moix197/db/utils/systemIds";
import { isObjectIdString } from "@moix197/helpers";
import RateLimitBucket from "@/data/models/RateLimitBucket.model";

/**
 * Registers the Mongo-backed store used by `durable: true` rate-limit
 * policies (LLM budget, AI draft regenerate, magic-link and invite email
 * limits) whenever Redis is not healthy. Idempotent; safe to call from both
 * instrumentation and the per-route config setup.
 *
 * The tenant id is SYSTEM_TENANT_ID when set, else the id the system
 * bootstrap resolved from the database. Without either nothing is
 * registered, and durable limits fail closed (throw) unless Redis is up.
 * An invalid (non-ObjectId) value throws here, at startup (instrumentation),
 * instead of failing every limited request (auth endpoints would answer 500).
 */
export function setupDurableRateLimitStore(): void {
    const systemTenantId = getSystemTenantId();
    if (!systemTenantId) {
        console.warn(
            "[Setup] System tenant id unresolved (SYSTEM_TENANT_ID unset and bootstrap has not completed): durable rate limits need Redis or will fail closed",
        );
        return;
    }
    if (!isObjectIdString(systemTenantId)) {
        throw new Error(
            "[Setup] SYSTEM_TENANT_ID must be the system tenant's 24-hex ObjectId (durable rate limits cannot start)",
        );
    }
    setDurableRateLimitStore(
        createMongoRateLimitStore({ bucketModel: RateLimitBucket, tenantId: systemTenantId }),
    );
}
