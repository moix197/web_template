import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createMemoryStore } from "@moix197/rate-limit/server";
import { consumeMagicLinkEmailBudget } from "../lib/magicLinkRateLimit";

const req = () => new Request("http://localhost/api/auth/send-magic-link", { method: "POST" });

describe("consumeMagicLinkEmailBudget", () => {
    let store: ReturnType<typeof createMemoryStore>;
    const logger = { warn: vi.fn() };

    beforeEach(() => {
        store = createMemoryStore();
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    const consume = (email: string) =>
        consumeMagicLinkEmailBudget(req(), email, { store, logger });

    it("allows 3 requests per normalized email, then refuses", async () => {
        expect(await consume("victim@example.com")).toBe(true);
        expect(await consume("VICTIM@example.com")).toBe(true);
        expect(await consume(" victim@Example.com ")).toBe(true);
        expect(await consume("Victim@Example.com")).toBe(false);
    });

    it("keeps separate budgets per email", async () => {
        for (let i = 0; i < 3; i++) await consume("a@example.com");
        expect(await consume("a@example.com")).toBe(false);
        expect(await consume("b@example.com")).toBe(true);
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
        for (let i = 0; i < 3; i++) expect(await consumeMagicLinkEmailBudget(req(), "d@example.com", deps)).toBe(true);
        expect(await consumeMagicLinkEmailBudget(req(), "d@example.com", deps)).toBe(false);
        expect(increment).toHaveBeenCalledTimes(4);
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
