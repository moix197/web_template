// Per-email abuse limits for /api/auth/send-magic-link. The per-IP limit lives
// in the route's routeConfig.rateLimit and runs first (middleware), so requests
// it rejects never reach these counters.
//
// Two tiers, checked in order:
//  1. per email + client IP (default 3 / window): one source can't mail an
//     inbox more often than that, and can't spend anyone else's allowance.
//     Only when the client IP is known: without one, a shared per-email
//     bucket would let any single client block a victim's mail.
//  2. per email across all IPs (default 5 / window): ceiling on how much mail
//     an inbox receives and how many links / OTP codes are issued for it,
//     however many IPs the requests come from. Only requests that pass tier 1
//     count.
// Issuing a link never revokes earlier ones (they expire with their TTL), so
// an attacker can't invalidate the link a victim already received. Aliases
// (plus-addressing, dots) are distinct addresses with their own budgets.
import { createHash } from "crypto";
import { clientIpKey, rateLimit, RateLimitError } from "@moix197/rate-limit/server";
import type { RateLimitDeps, RateLimitPolicy } from "@moix197/rate-limit/server";
import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_EMAIL_IP_LIMIT = 3;
const DEFAULT_EMAIL_LIMIT = 5;

function readPositiveIntEnv(name: string, fallback: number): number {
    const parsed = parseInt(process.env[name] ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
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
 * Consumes the email+IP allowance (only when the client IP is known), then
 * the email ceiling. Returns false when either is exhausted (the caller
 * answers normally but sends nothing, so limits can't enumerate addresses).
 */
export async function consumeMagicLinkEmailBudget(
    req: Request,
    email: string,
    deps?: RateLimitDeps,
): Promise<boolean> {
    const normalized = normalizeEmail(email);
    const ipKey = clientIpKey(req);
    if (ipKey !== null) {
        const perSource = emailPolicy(
            "magic-link-email-ip",
            hashKey(normalized, ipKey),
            readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL_IP", DEFAULT_EMAIL_IP_LIMIT),
        );
        if (!(await consumeOrRefuse(req, perSource, deps))) return false;
    }

    const ceiling = emailPolicy(
        "magic-link-email",
        hashKey(normalized),
        readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL", DEFAULT_EMAIL_LIMIT),
    );
    return consumeOrRefuse(req, ceiling, deps);
}
