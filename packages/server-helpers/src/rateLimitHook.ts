import { getByPath } from "@moix197/helpers";

/**
 * `rateLimit` lifecycle hook: caps how often an identity can trigger an
 * expensive transition (e.g. AI draft regeneration).
 *
 * ```ts
 * {
 *   type: "rateLimit",
 *   triggerFields: ["status"],
 *   condition: { path: "status", equals: "regenerating" },
 *   keyFrom: "userTenant._id",   // path on the hook's user context
 *   prefix: "ai-draft-regenerate",
 *   limit: 10,
 *   windowMs: 3_600_000,
 * }
 * ```
 *
 * Throws `RateLimitError` (a 429 `UserFacingError`) when exceeded, and an
 * error when the key can't be resolved or the durable counter store is
 * unavailable (fail closed).
 */
export interface RateLimitHookConfig {
    type: "rateLimit";
    keyFrom: string;
    prefix: string;
    limit: number;
    windowMs: number;
}

// rateLimit() only reads the request when the policy has no explicit key.
const INTERNAL_REQUEST_URL = "http://internal/hooks/rate-limit";

export async function runRateLimitHook(hook: RateLimitHookConfig, user: unknown): Promise<void> {
    const keyValue = getByPath(user, hook.keyFrom);
    if (keyValue === undefined || keyValue === null || keyValue === "") {
        throw new Error(`rateLimit hook: could not resolve key "${hook.keyFrom}"`);
    }
    // Loaded lazily so only configs that use this hook pull in the rate-limit stack.
    const { rateLimit } = await import("@moix197/rate-limit/server");
    await rateLimit(new Request(INTERNAL_REQUEST_URL), {
        strategy: "fixed-window",
        limit: hook.limit,
        windowMs: hook.windowMs,
        prefix: hook.prefix,
        key: String(keyValue),
        // Shared across instances (Redis, else the Mongo store) and fails
        // closed if the counter is unavailable: the transition is refused.
        durable: true,
        pinDurableStore: true,
    });
}
