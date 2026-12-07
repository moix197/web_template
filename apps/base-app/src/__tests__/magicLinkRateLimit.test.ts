import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createMemoryStore } from "@moix197/rate-limit/server";
import { consumeMagicLinkEmailBudget } from "../lib/magicLinkRateLimit";

const req = () => new Request("http://localhost/api/auth/send-magic-link", { method: "POST" });

describe("consumeMagicLinkEmailBudget", () => {
    let store: ReturnType<typeof createMemoryStore>;
    const logger = { warn: vi.fn() };

    beforeEach(() => {
        store = createMemoryStore();
        // No client IP unless a test sets a trusted proxy.
        vi.stubEnv("VERCEL", "");
        vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "");
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    const consume = (email: string) =>
        consumeMagicLinkEmailBudget(req(), email, { store, logger });

    // Regression: with no IP, tier 1 was one shared bucket per email, so one
    // client could block a victim's mail after 3 requests.
    it("without a client IP skips the email+IP tier and applies the ceiling (5 per normalized email)", async () => {
        for (const email of ["victim@example.com", "VICTIM@example.com", " victim@Example.com ", "victim@example.COM", "Victim@example.com"]) {
            expect(await consume(email)).toBe(true);
        }
        expect(await consume("Victim@Example.com")).toBe(false);
    });

    it("keeps separate budgets per email (aliases are distinct)", async () => {
        for (let i = 0; i < 5; i++) await consume("a@example.com");
        expect(await consume("a@example.com")).toBe(false);
        expect(await consume("b@example.com")).toBe(true);
        expect(await consume("a+1@example.com")).toBe(true);
    });

    describe("per email + IP, then per-email ceiling", () => {
        const fromIp = (ip: string) =>
            new Request("http://localhost/api/auth/send-magic-link", {
                method: "POST",
                headers: { "x-forwarded-for": ip },
            });
        const consumeFrom = (ip: string, email = "victim@example.com") =>
            consumeMagicLinkEmailBudget(fromIp(ip), email, { store, logger });

        beforeEach(() => {
            vi.stubEnv("VERCEL", "");
            vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "1");
        });

        // Regression: one attacker IP spent the victim's whole per-email allowance.
        it("an attacker IP can't spend the victim's allowance", async () => {
            for (let i = 0; i < 5; i++) await consumeFrom("198.51.100.66");
            expect(await consumeFrom("203.0.113.10")).toBe(true);
        });

        it("caps one source at 3 per email (email bombing from one IP unchanged)", async () => {
            for (let i = 0; i < 3; i++) expect(await consumeFrom("198.51.100.66")).toBe(true);
            expect(await consumeFrom("198.51.100.66")).toBe(false);
        });

        it("caps the email at 5 across IPs; source-refused requests don't count", async () => {
            const results: boolean[] = [];
            for (let ip = 1; ip <= 4; ip++) {
                // 5 tries per IP: the 4th and 5th are refused by the email+IP tier
                for (let i = 0; i < 5; i++) results.push(await consumeFrom(`198.51.100.${ip}`));
            }
            expect(results.filter(Boolean)).toHaveLength(5);
            expect(await consumeFrom("203.0.113.10")).toBe(false);
            expect(await consumeFrom("203.0.113.10", "other@example.com")).toBe(true);
        });

        // Regression: each IPv6 /128 had its own email+IP budget.
        it("shares the email+IP budget across one IPv6 /64", async () => {
            for (let i = 1; i <= 3; i++) expect(await consumeFrom(`2001:db8:1:2::${i}`)).toBe(true);
            expect(await consumeFrom("2001:db8:1:2::99")).toBe(false);
        });

        it("honours MAGIC_LINK_RATE_LIMIT_PER_EMAIL_IP", async () => {
            vi.stubEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL_IP", "1");
            expect(await consumeFrom("198.51.100.66")).toBe(true);
            expect(await consumeFrom("198.51.100.66")).toBe(false);
            expect(await consumeFrom("198.51.100.67")).toBe(true);
        });
    });

    it("honours MAGIC_LINK_RATE_LIMIT_PER_EMAIL", async () => {
        vi.stubEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL", "1");
        expect(await consume("c@example.com")).toBe(true);
        expect(await consume("c@example.com")).toBe(false);
    });

    // Vercel case: no Redis. The budget must live in the durable store, not per-process memory.
    it("counts in the durable store when Redis is down", async () => {
        const increment = vi.fn(store.increment);
        const deps = { durableStore: { get: store.get, increment }, isRedisHealthy: async () => false, logger };
        for (let i = 0; i < 5; i++) expect(await consumeMagicLinkEmailBudget(req(), "d@example.com", deps)).toBe(true);
        expect(await consumeMagicLinkEmailBudget(req(), "d@example.com", deps)).toBe(false);
        // No client IP: only the ceiling counts (5 allowed + the refused 6th)
        expect(increment).toHaveBeenCalledTimes(6);
    });

    // Pinned: a Redis flap must not move the count between stores.
    it("counts in the durable store even while Redis is healthy", async () => {
        const increment = vi.fn(store.increment);
        const redis = { eval: vi.fn() };
        const deps = {
            durableStore: { get: store.get, increment },
            isRedisHealthy: async () => true,
            getRedis: () => redis as unknown as import("ioredis").Redis,
            // Far ahead so the module's 5 s Redis health cache is re-checked
            clock: { now: () => Date.now() + 3_600_000 },
            logger,
        };
        expect(await consumeMagicLinkEmailBudget(req(), "f@example.com", deps)).toBe(true);
        expect(increment).toHaveBeenCalledTimes(1);
        expect(redis.eval).not.toHaveBeenCalled();
    });

    it("fails closed when the durable store errors", async () => {
        const deps = {
            durableStore: { get: vi.fn(), increment: vi.fn().mockRejectedValue(new Error("mongo down")) },
            isRedisHealthy: async () => false,
            logger,
        };
        await expect(consumeMagicLinkEmailBudget(req(), "e@example.com", deps)).rejects.toThrow("mongo down");
    });
});
