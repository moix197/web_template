// Abuse limits for /api/auth/send-magic-link: per client IP (email bombing,
// bulk sign-ups) and per normalized email (bounds mail to one inbox and how
// often anyone can replace that inbox's pending links).
import {
    consumeSystemRateLimit,
    getClientIp,
    hashRateLimitIdentifier,
    readPositiveIntEnv,
} from "./rateLimit";

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_IP_LIMIT = 10;
const DEFAULT_EMAIL_LIMIT = 3;

export function normalizeEmailForRateLimit(email: string): string {
    return email.trim().toLowerCase();
}

/**
 * Consumes the IP limit (skipped when the client IP is unknown), then the
 * email limit. Returns which one blocked the request, or null when it may
 * proceed. An IP-limited request doesn't count against the email so a single
 * abusive IP can't burn other inboxes' budget.
 */
export async function checkMagicLinkRateLimit(
    req: Request,
    email: string
): Promise<"ip" | "email" | null> {
    const windowMs = readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_WINDOW_MS", DEFAULT_WINDOW_MS);

    const ip = getClientIp(req);
    if (ip) {
        const ipResult = await consumeSystemRateLimit({
            key: `magic-link:ip:${ip}`,
            limit: readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_PER_IP", DEFAULT_IP_LIMIT),
            windowMs,
        });
        if (!ipResult.allowed) return "ip";
    }

    const emailKey = hashRateLimitIdentifier(normalizeEmailForRateLimit(email));
    const emailResult = await consumeSystemRateLimit({
        key: `magic-link:email:${emailKey}`,
        limit: readPositiveIntEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL", DEFAULT_EMAIL_LIMIT),
        windowMs,
    });
    return emailResult.allowed ? null : "email";
}
