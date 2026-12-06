// Request helpers for rate limiting public endpoints with the shared
// Mongo-backed limiter (works across serverless instances, no Redis).
import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { consumeRateLimit, type RateLimitResult } from "@moix197/db/server";
import RateLimitBucket from "@/data/models/RateLimitBucket.model";

let warnedMissingClientIp = false;

/**
 * Client IP from proxy headers: first `x-forwarded-for` entry, then
 * `x-real-ip`. Vercel overwrites both; behind a self-hosted proxy it must
 * overwrite them too, or clients can pick their own bucket. Returns null when
 * no valid IP is present: callers skip per-IP limits rather than share one
 * bucket, which would block every real user on setups without a proxy.
 */
export function getClientIp(req: Request): string | null {
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const candidates = [forwarded, req.headers.get("x-real-ip")?.trim()];
    const ip = candidates.find((value) => value && isIP(value)) ?? null;
    if (!ip && !warnedMissingClientIp) {
        warnedMissingClientIp = true;
        console.warn(
            "[rateLimit] Could not determine client IP; per-IP limits are skipped. " +
                "Configure your reverse proxy to set X-Forwarded-For (e.g. nginx: proxy_set_header X-Forwarded-For $remote_addr)."
        );
    }
    return ip;
}

/** Positive integer from env, else `fallback` (unset, empty or invalid values). */
export function readPositiveIntEnv(name: string, fallback: number): number {
    const value = Number(process.env[name]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** Stable, non-reversible key part so PII (emails) isn't stored in counters. */
export function hashRateLimitIdentifier(value: string): string {
    return createHash("sha256").update(value).digest("hex");
}

/** Consumes one hit of `key` in the system tenant's rate limit buckets. */
export async function consumeSystemRateLimit(params: {
    key: string;
    limit: number;
    windowMs: number;
}): Promise<RateLimitResult> {
    const tenantId = process.env.SYSTEM_TENANT_ID;
    if (!tenantId) throw new Error("SYSTEM_TENANT_ID is not configured");
    return consumeRateLimit({ ...params, tenantId, bucketModel: RateLimitBucket });
}
