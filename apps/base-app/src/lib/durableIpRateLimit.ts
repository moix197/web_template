import type { RateLimitPolicy } from "@moix197/rate-limit/server";

interface DurableIpRateLimitOptions {
    windowMs?: number;
    /**
     * Site-wide limit per window for requests with no known client IP (no
     * `VERCEL`, no `RATE_LIMIT_TRUSTED_PROXY`): all of them share one bucket
     * instead of skipping the limit. Use `noIpSiteWideLimit` to read it from env.
     */
    noIpLimit?: number;
}

/**
 * Per-IP route limit for unauthenticated endpoints that send email or write
 * (magic link, OTP verify, PWA bridge). `durable` keeps the counter shared
 * across serverless instances (Redis, else Mongo); sliding-window has no
 * durable store, so these use fixed-window.
 *
 * The IP comes from `extractIp` (`RATE_LIMIT_TRUSTED_PROXY` / `VERCEL`), IPv6
 * keyed by /64. With no valid client IP the request counts in one site-wide
 * bucket limited to `noIpLimit` (a backstop sized above normal traffic);
 * without `noIpLimit` the limit is skipped.
 */
export function durableIpRateLimit(limit: number, options: DurableIpRateLimitOptions = {}): RateLimitPolicy {
    const { windowMs = 60_000, noIpLimit } = options;
    return {
        strategy: "fixed-window",
        limit,
        windowMs,
        keyBy: ["ip"],
        durable: true,
        ...(noIpLimit ? { noIpFallback: { siteWideLimit: noIpLimit } } : {}),
    };
}

/** Positive integer from env `name` (requests per window with no client IP), else `fallback`. */
export function noIpSiteWideLimit(name: string, fallback: number): number {
    const parsed = parseInt(process.env[name] ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
