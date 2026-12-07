import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createMemoryStore, rateLimit, RateLimitError } from "@moix197/rate-limit/server";
import { durableIpRateLimit, noIpSiteWideLimit } from "../lib/durableIpRateLimit";

const req = (ip?: string) =>
    new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: ip ? { "x-forwarded-for": ip } : {},
    });

function makeDurableDeps() {
    const shared = createMemoryStore();
    const increment = vi.fn(shared.increment);
    return {
        increment,
        deps: {
            durableStore: { get: shared.get, increment },
            isRedisHealthy: async () => false,
            logger: { warn: vi.fn() },
        },
    };
}

describe("durableIpRateLimit", () => {
    beforeEach(() => {
        // Docker behind one reverse proxy that appends X-Forwarded-For
        vi.stubEnv("VERCEL", "");
        vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "1");
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("builds a durable fixed-window per-IP policy", () => {
        expect(durableIpRateLimit("test-route", 5)).toEqual({
            strategy: "fixed-window",
            prefix: "test-route",
            limit: 5,
            windowMs: 60_000,
            keyBy: ["ip"],
            durable: true,
        });
    });

    // Vercel case: no Redis. The per-IP counter must live in the durable store.
    it("counts per IP in the durable store when Redis is down", async () => {
        const { increment, deps } = makeDurableDeps();
        const policy = durableIpRateLimit("test-route", 2);

        await rateLimit(req("203.0.113.1"), policy, deps);
        await rateLimit(req("203.0.113.1"), policy, deps);
        await expect(rateLimit(req("203.0.113.1"), policy, deps)).rejects.toBeInstanceOf(RateLimitError);
        await expect(rateLimit(req("203.0.113.2"), policy, deps)).resolves.toEqual(expect.objectContaining({ allowed: true }));
        expect(increment).toHaveBeenCalledTimes(4);
    });

    // Regression: without a valid IP every request shared one "unknown" bucket,
    // so 5 requests/min blocked login (send-magic-link, verify-otp) site-wide.
    it("without noIpLimit, skips the per-IP limit instead of sharing one bucket when the client IP is unknown", async () => {
        const { increment, deps } = makeDurableDeps();
        const policy = durableIpRateLimit("test-route", 2);

        for (let i = 0; i < 10; i++) {
            await expect(rateLimit(req(i % 2 ? "garbage" : undefined), policy, deps)).resolves.toEqual(
                expect.objectContaining({ allowed: true }),
            );
        }
        expect(increment).not.toHaveBeenCalled();
    });

    // Regression: with no client IP (default Docker) unauthenticated email /
    // write endpoints had no limit at all.
    it("with noIpLimit, counts no-IP requests in one durable site-wide bucket", async () => {
        const { increment, deps } = makeDurableDeps();
        const policy = durableIpRateLimit("test-route", 2, { noIpLimit: 4 });
        expect(policy.noIpFallback).toEqual({ siteWideLimit: 4 });

        for (let i = 0; i < 4; i++) {
            await expect(rateLimit(req(i % 2 ? "garbage" : undefined), policy, deps)).resolves.toEqual(
                expect.objectContaining({ allowed: true, limit: 4 }),
            );
        }
        await expect(rateLimit(req(), policy, deps)).rejects.toBeInstanceOf(RateLimitError);
        // A client with a known IP keeps its own per-IP bucket
        await expect(rateLimit(req("203.0.113.1"), policy, deps)).resolves.toEqual(expect.objectContaining({ limit: 2 }));
        expect(increment).toHaveBeenCalledTimes(6);
    });

    it("noIpSiteWideLimit reads a positive integer from env, else the fallback", () => {
        expect(noIpSiteWideLimit("RATE_LIMIT_NO_IP_TEST", 30)).toBe(30);
        vi.stubEnv("RATE_LIMIT_NO_IP_TEST", "100");
        expect(noIpSiteWideLimit("RATE_LIMIT_NO_IP_TEST", 30)).toBe(100);
        vi.stubEnv("RATE_LIMIT_NO_IP_TEST", "-1");
        expect(noIpSiteWideLimit("RATE_LIMIT_NO_IP_TEST", 30)).toBe(30);
    });
});
