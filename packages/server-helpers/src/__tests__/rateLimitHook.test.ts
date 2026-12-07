import { describe, it, expect, vi, beforeEach } from "vitest";

const rateLimit = vi.hoisted(() => vi.fn());
vi.mock("@moix197/rate-limit/server", () => ({ rateLimit }));

import { runRateLimitHook, type RateLimitHookConfig } from "../rateLimitHook";

function makeHook(overrides: Partial<RateLimitHookConfig> = {}): RateLimitHookConfig {
    return { type: "rateLimit", keyFrom: "userTenant._id", prefix: "p", limit: 3, windowMs: 1000, ...overrides };
}

const user = { userTenant: { _id: "ut_1", tenantId: { _id: "tenant_1" } } };

beforeEach(() => {
    rateLimit.mockReset();
    rateLimit.mockResolvedValue({ allowed: true });
});

describe("runRateLimitHook", () => {
    it("consumes a fixed-window bucket keyed by the resolved user path", async () => {
        await runRateLimitHook(makeHook(), user);
        expect(rateLimit).toHaveBeenCalledWith(
            expect.any(Request),
            { strategy: "fixed-window", limit: 3, windowMs: 1000, prefix: "p", key: "ut_1", durable: true, pinDurableStore: true },
        );
    });

    it("propagates the limiter's error when exceeded", async () => {
        rateLimit.mockRejectedValue(new Error("Rate limit exceeded"));
        await expect(runRateLimitHook(makeHook(), user)).rejects.toThrow("Rate limit exceeded");
    });

    it("fails closed when the key cannot be resolved", async () => {
        await expect(runRateLimitHook(makeHook({ keyFrom: "userTenant.missing" }), user)).rejects.toThrow(
            'could not resolve key "userTenant.missing"',
        );
        expect(rateLimit).not.toHaveBeenCalled();
    });
});
