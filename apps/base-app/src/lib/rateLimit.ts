// Request helpers for rate limiting public endpoints with the shared
// Mongo-backed limiter (works across serverless instances, no Redis).
import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { consumeRateLimit, type RateLimitResult } from "@moix197/db/server";
import RateLimitBucket from "@/data/models/RateLimitBucket.model";

const UNKNOWN_IP = "unknown";

/**
 * Client IP from proxy headers: first `x-forwarded-for` entry, then
 * `x-real-ip`. Vercel overwrites both; behind a self-hosted proxy it must
 * overwrite them too, or clients can pick their own bucket. Requests without a
 * valid IP share one "unknown" bucket (fails closed rather than unlimited).
 */
export function getClientIp(req: Request): string {
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const candidates = [forwarded, req.headers.get("x-real-ip")?.trim()];
    return candidates.find((ip) => ip && isIP(ip)) ?? UNKNOWN_IP;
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
