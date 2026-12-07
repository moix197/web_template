// Runs consumeTenantLlmBudget against the real @moix197/rate-limit with Redis
// down (the Vercel case) to prove the budget is durable and fails closed.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@moix197/queue/server", () => ({
    getRedisConnection: vi.fn(() => {
        throw new Error("no redis");
    }),
    isRedisHealthy: vi.fn(async () => false),
}));

import {
    createMemoryStore,
    setDurableRateLimitStore,
    RateLimitStoreUnavailableError,
} from "@moix197/rate-limit/server";
import type { RateLimitStore } from "@moix197/rate-limit/server";
import { consumeTenantLlmBudget } from "../llmBudget";

const TENANT_ID = "64b000000000000000000001";

beforeEach(() => {
    vi.stubEnv("AI_LLM_TENANT_DAILY_REQUESTS", "2");
    setDurableRateLimitStore(null);
});
afterEach(() => {
    vi.unstubAllEnvs();
    setDurableRateLimitStore(null);
});

describe("consumeTenantLlmBudget without Redis", () => {
    it("counts in the registered durable store", async () => {
        const shared = createMemoryStore();
        const increment = vi.fn(shared.increment);
        const durable: RateLimitStore = { get: shared.get, increment };
        setDurableRateLimitStore(durable);

        await expect(consumeTenantLlmBudget(TENANT_ID)).resolves.toBe(true);
        await expect(consumeTenantLlmBudget(TENANT_ID)).resolves.toBe(true);
        await expect(consumeTenantLlmBudget(TENANT_ID)).resolves.toBe(false);
        expect(increment).toHaveBeenCalledTimes(3);
    });

    it("fails closed when no durable store is registered", async () => {
        await expect(consumeTenantLlmBudget(TENANT_ID)).rejects.toBeInstanceOf(RateLimitStoreUnavailableError);
    });

    it("fails closed when the durable store errors", async () => {
        setDurableRateLimitStore({
            get: vi.fn(),
            increment: vi.fn().mockRejectedValue(new Error("mongo down")),
        });
        await expect(consumeTenantLlmBudget(TENANT_ID)).rejects.toThrow("mongo down");
    });
});
