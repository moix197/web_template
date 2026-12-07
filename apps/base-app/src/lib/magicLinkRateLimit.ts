// Per-email abuse limit for /api/auth/send-magic-link. The per-IP limit lives
// in the route's routeConfig.rateLimit; this one bounds how much mail a single
// inbox receives (and how often its pending links can be replaced) no matter
// how many IPs the requests come from.
import { createHash } from "crypto";
import { rateLimit, RateLimitError } from "@moix197/rate-limit/server";
import type { RateLimitDeps } from "@moix197/rate-limit/server";

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_EMAIL_LIMIT = 3;

function readPositiveIntEnv(name: string, fallback: number): number {
    const parsed = parseInt(process.env[name] ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function normalizeEmailForRateLimit(email: string): string {
    return email.trim().toLowerCase();
}

// Hashed so raw addresses never end up in Redis keys or logs.
function emailRateLimitKey(email: string): string {
    return createHash("sha256")
        .update(normalizeEmailForRateLimit(email))
        .digest("hex");
}

/**
 * Consumes one unit of the email's budget. Returns false when the email is
 * over its limit (the caller answers normally but sends nothing, so limits
 * can't be used to enumerate addresses).
 */
export async function consumeMagicLinkEmailBudget(
    req: Request,
    email: string,
    deps?: RateLimitDeps,
): Promise<boolean> {
    try {
        await rateLimit(
            req,
            {
                strategy: "fixed-window",
                prefix: "magic-link-email",
                key: emailRateLimitKey(email),
                limit: readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL", DEFAULT_EMAIL_LIMIT),
                windowMs: readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_WINDOW_MS", DEFAULT_WINDOW_MS),
                // Shared across serverless instances; a store outage fails
                // closed (the route errors instead of sending unthrottled mail).
                durable: true,
                pinDurableStore: true,
            },
            deps,
        );
        return true;
    } catch (error) {
        if (error instanceof RateLimitError) return false;
        throw error;
    }
}
