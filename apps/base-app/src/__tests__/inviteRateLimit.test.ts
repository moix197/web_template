import { describe, it, expect, vi, beforeEach } from "vitest";
import { createMemoryStore, RateLimitError } from "@moix197/rate-limit/server";
import {
    consumeWorkspaceInviteBudget,
    INVITES_PER_TENANT_PER_DAY,
    INVITES_PER_USER_PER_HOUR,
} from "../lib/inviteRateLimit";

const req = () => new Request("http://localhost/api/generateWorkspaceInvite", { method: "POST" });

describe("consumeWorkspaceInviteBudget", () => {
    let store: ReturnType<typeof createMemoryStore>;
    const logger = { warn: vi.fn() };

    beforeEach(() => {
        store = createMemoryStore();
    });

    const consume = (tenantId: string, userId: string) =>
        consumeWorkspaceInviteBudget(req(), { tenantId, userId }, { store, logger });

    it("limits one inviting user across tenants", async () => {
        for (let i = 0; i < INVITES_PER_USER_PER_HOUR; i++) {
            await consume(`tenant-${i}`, "user-1");
        }
        await expect(consume("tenant-x", "user-1")).rejects.toBeInstanceOf(RateLimitError);
        await expect(consume("tenant-x", "user-2")).resolves.toBeUndefined();
    });

    it("limits one tenant across inviting users", async () => {
        for (let i = 0; i < INVITES_PER_TENANT_PER_DAY; i++) {
            await consume("tenant-1", `user-${i}`);
        }
        await expect(consume("tenant-1", "user-new")).rejects.toBeInstanceOf(RateLimitError);
        await expect(consume("tenant-2", "user-new")).resolves.toBeUndefined();
    });

    // Vercel case: no Redis. Both budgets must hit the durable store, not per-process memory.
    it("counts both budgets in the durable store when Redis is down", async () => {
        const increment = vi.fn(store.increment);
        const deps = { durableStore: { get: store.get, increment }, isRedisHealthy: async () => false, logger };
        await consumeWorkspaceInviteBudget(req(), { tenantId: "tenant-d", userId: "user-d" }, deps);
        expect(increment).toHaveBeenCalledTimes(2);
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
        await consumeWorkspaceInviteBudget(req(), { tenantId: "tenant-e", userId: "user-e" }, deps);
        expect(increment).toHaveBeenCalledTimes(2);
        expect(redis.eval).not.toHaveBeenCalled();
    });
});
