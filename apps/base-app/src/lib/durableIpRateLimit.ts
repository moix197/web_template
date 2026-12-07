import type { RateLimitPolicy } from "@moix197/rate-limit/server";

/**
 * Per-IP route limit for unauthenticated endpoints that send email or write
 * (magic link, OTP verify, PWA bridge). `durable` keeps the counter shared
 * across serverless instances (Redis, else Mongo); sliding-window has no
 * durable store, so these use fixed-window.
 */
export function durableIpRateLimit(limit: number, windowMs = 60_000): RateLimitPolicy {
    return { strategy: "fixed-window", limit, windowMs, keyBy: ["ip"], durable: true };
}
