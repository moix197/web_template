import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const rateLimit = vi.hoisted(() => vi.fn());

vi.mock("@moix197/rate-limit/server", () => {
    class RateLimitError extends Error {}
    return { rateLimit, RateLimitError };
});

import { RateLimitError } from "@moix197/rate-limit/server";
import {
    consumeTenantLlmBudget,
    resolveTenantDailyLlmRequests,
    DEFAULT_TENANT_DAILY_LLM_REQUESTS,
} from "../llmBudget";

beforeEach(() => {
    rateLimit.mockReset();
    delete process.env.AI_LLM_TENANT_DAILY_REQUESTS;
});
afterEach(() => {
    delete process.env.AI_LLM_TENANT_DAILY_REQUESTS;
});

describe("consumeTenantLlmBudget", () => {
    it("uses a per-tenant 24h fixed-window bucket", async () => {
        rateLimit.mockResolvedValue({ allowed: true });
        await expect(consumeTenantLlmBudget("tenant_1")).resolves.toBe(true);
        expect(rateLimit).toHaveBeenCalledWith(
            expect.any(Request),
            expect.objectContaining({
                strategy: "fixed-window",
                limit: DEFAULT_TENANT_DAILY_LLM_REQUESTS,
                windowMs: 86_400_000,
                prefix: "ai-llm-daily",
                key: "tenant_1",
                durable: true,
                pinDurableStore: true,
            }),
        );
    });

    it("returns false when the bucket is exhausted", async () => {
        rateLimit.mockRejectedValue(new RateLimitError({ limit: 300, remaining: 0, resetAt: Date.now() + 1000, retryAfter: 1 }));
        await expect(consumeTenantLlmBudget("tenant_1")).resolves.toBe(false);
    });

    it("propagates unexpected errors", async () => {
        rateLimit.mockRejectedValue(new Error("boom"));
        await expect(consumeTenantLlmBudget("tenant_1")).rejects.toThrow("boom");
    });

    it("reads AI_LLM_TENANT_DAILY_REQUESTS with a safe fallback", () => {
        process.env.AI_LLM_TENANT_DAILY_REQUESTS = "50";
        expect(resolveTenantDailyLlmRequests()).toBe(50);
        process.env.AI_LLM_TENANT_DAILY_REQUESTS = "0";
        expect(resolveTenantDailyLlmRequests()).toBe(DEFAULT_TENANT_DAILY_LLM_REQUESTS);
    });
});
