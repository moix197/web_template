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
});
