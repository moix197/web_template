import { rateLimit, RateLimitError } from "@moix197/rate-limit/server";

/** Default cap on LLM requests (classification + generation) per tenant per day. */
export const DEFAULT_TENANT_DAILY_LLM_REQUESTS = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

export const LLM_BUDGET_EXHAUSTED_MESSAGE =
    "Daily AI budget for this workspace is exhausted; try again tomorrow.";

/** `AI_LLM_TENANT_DAILY_REQUESTS` — invalid or non-positive values fall back to the default. */
export function resolveTenantDailyLlmRequests(): number {
    const parsed = Number.parseInt(process.env.AI_LLM_TENANT_DAILY_REQUESTS ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TENANT_DAILY_LLM_REQUESTS;
}

// rateLimit() only reads the request when the policy has no explicit key.
const INTERNAL_REQUEST_URL = "http://internal/ai-email/llm-budget";

/**
 * Consumes one LLM request from the tenant's daily budget (fixed 24h window,
 * shared via Redis when available, per-process memory otherwise).
 * Returns false when the budget is exhausted; other errors propagate.
 */
export async function consumeTenantLlmBudget(tenantId: string): Promise<boolean> {
    try {
        await rateLimit(new Request(INTERNAL_REQUEST_URL), {
            strategy: "fixed-window",
            limit: resolveTenantDailyLlmRequests(),
            windowMs: DAY_MS,
            prefix: "ai-llm-daily",
            key: String(tenantId),
        });
        return true;
    } catch (err) {
        if (err instanceof RateLimitError) return false;
        throw err;
    }
}
