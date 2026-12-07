import { describe, it, expect, vi } from "vitest";
import { createMemoryStore, rateLimit, RateLimitError } from "@moix197/rate-limit/server";
import { durableIpRateLimit } from "../lib/durableIpRateLimit";

const req = (ip: string) =>
    new Request("http://localhost/api/auth/verify-otp", { method: "POST", headers: { "x-forwarded-for": ip } });

describe("durableIpRateLimit", () => {
    it("builds a durable fixed-window per-IP policy", () => {
        expect(durableIpRateLimit(5)).toEqual({
            strategy: "fixed-window",
            limit: 5,
            windowMs: 60_000,
            keyBy: ["ip"],
            durable: true,
        });
    });

    // Vercel case: no Redis. The per-IP counter must live in the durable store.
    it("counts per IP in the durable store when Redis is down", async () => {
        const shared = createMemoryStore();
        const increment = vi.fn(shared.increment);
        const deps = {
            durableStore: { get: shared.get, increment },
            isRedisHealthy: async () => false,
            logger: { warn: vi.fn() },
        };
        const policy = durableIpRateLimit(2);

        await rateLimit(req("203.0.113.1"), policy, deps);
        await rateLimit(req("203.0.113.1"), policy, deps);
        await expect(rateLimit(req("203.0.113.1"), policy, deps)).rejects.toBeInstanceOf(RateLimitError);
        await expect(rateLimit(req("203.0.113.2"), policy, deps)).resolves.toEqual(expect.objectContaining({ allowed: true }));
        expect(increment).toHaveBeenCalledTimes(4);
    });
});
