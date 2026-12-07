import { setDurableRateLimitStore } from "@moix197/rate-limit/server";
import { createMongoRateLimitStore } from "@moix197/db/server";
import { isObjectIdString } from "@moix197/helpers";
import RateLimitBucket from "@/data/models/RateLimitBucket.model";

/**
 * Registers the Mongo-backed store used by `durable: true` rate-limit
 * policies (LLM budget, AI draft regenerate, magic-link and invite email
 * limits) whenever Redis is not healthy. Idempotent; safe to call from both
 * instrumentation and the per-route config setup.
 *
 * Without SYSTEM_TENANT_ID nothing is registered, and durable limits fail
 * closed (throw) unless Redis is up. An invalid (non-ObjectId) value throws
 * here, at startup (instrumentation), instead of failing every limited
 * request (auth endpoints would answer 500).
 */
export function setupDurableRateLimitStore(): void {
    const systemTenantId = process.env.SYSTEM_TENANT_ID;
    if (!systemTenantId) {
        console.warn("[Setup] SYSTEM_TENANT_ID not set: durable rate limits need Redis or will fail closed");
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
