// Per-email abuse limits for /api/auth/send-magic-link. The per-IP limit lives
// in the route's routeConfig.rateLimit and runs first (middleware), so requests
// it rejects never reach these counters.
//
// Two tiers, checked in order:
//  1. per email + client IP (default 3 / window): one source can't mail an
//     inbox more often than before, and can't spend anyone else's allowance.
//  2. per email across all IPs (default 10 / window): ceiling on how much mail
//     an inbox receives (and how often its pending link is replaced) however
//     many IPs the requests come from. Only requests that pass tier 1 count.
// Locking a victim out therefore needs ceil(10 / 3) = 4+ distinct IPs per
// window instead of one; distributed mail to one inbox is capped at 10.
import { createHash } from "crypto";
import { extractIp, rateLimit, RateLimitError } from "@moix197/rate-limit/server";
import type { RateLimitDeps, RateLimitPolicy } from "@moix197/rate-limit/server";

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_EMAIL_IP_LIMIT = 3;
const DEFAULT_EMAIL_LIMIT = 10;
// Requests without a valid client IP share one tier-1 bucket per email.
const NO_IP = "no-ip";

function readPositiveIntEnv(name: string, fallback: number): number {
    const parsed = parseInt(process.env[name] ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function normalizeEmailForRateLimit(email: string): string {
    return email.trim().toLowerCase();
}

// Hashed so raw addresses (and IPs) never end up in Redis keys or logs.
function hashKey(...parts: string[]): string {
    return createHash("sha256").update(parts.join("\n")).digest("hex");
}

function emailPolicy(prefix: string, key: string, limit: number): RateLimitPolicy {
    return {
        strategy: "fixed-window",
        prefix,
        key,
        limit,
        windowMs: readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_WINDOW_MS", DEFAULT_WINDOW_MS),
        // Shared across serverless instances and pinned to the durable store;
        // an outage fails closed (the route errors instead of sending mail).
        durable: true,
        pinDurableStore: true,
    };
}

/** Consumes one unit; false when over the limit, other errors propagate. */
async function consumeOrRefuse(req: Request, policy: RateLimitPolicy, deps?: RateLimitDeps): Promise<boolean> {
    try {
        await rateLimit(req, policy, deps);
        return true;
    } catch (error) {
        if (error instanceof RateLimitError) return false;
        throw error;
    }
}

/**
 * Consumes the email+IP allowance, then the email ceiling. Returns false when
 * either is exhausted (the caller answers normally but sends nothing, so
 * limits can't be used to enumerate addresses).
 */
export async function consumeMagicLinkEmailBudget(
    req: Request,
    email: string,
    deps?: RateLimitDeps,
): Promise<boolean> {
    const normalized = normalizeEmailForRateLimit(email);
    const perSource = emailPolicy(
        "magic-link-email-ip",
        hashKey(normalized, extractIp(req) ?? NO_IP),
        readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL_IP", DEFAULT_EMAIL_IP_LIMIT),
    );
    if (!(await consumeOrRefuse(req, perSource, deps))) return false;

    const ceiling = emailPolicy(
        "magic-link-email",
        hashKey(normalized),
        readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL", DEFAULT_EMAIL_LIMIT),
    );
    return consumeOrRefuse(req, ceiling, deps);
}
