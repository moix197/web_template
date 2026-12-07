import type { RateLimitPolicy } from "@moix197/rate-limit/server";

/**
 * Per-IP route limit for unauthenticated endpoints that send email or write
 * (magic link, OTP verify, PWA bridge). `durable` keeps the counter shared
 * across serverless instances (Redis, else Mongo); sliding-window has no
 * durable store, so these use fixed-window.
 *
 * The IP comes from `extractIp` (`RATE_LIMIT_TRUSTED_PROXY` / `VERCEL`).
 * With no valid client IP the limit is skipped (warned once per process),
 * never a shared bucket; the per-email and per-token limits still apply.
 */
export function durableIpRateLimit(limit: number, windowMs = 60_000): RateLimitPolicy {
    return { strategy: "fixed-window", limit, windowMs, keyBy: ["ip"], durable: true };
}
