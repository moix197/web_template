import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    acquireTenantSlot,
    releaseTenantSlot,
    getTenantSlotKey,
} from "../tenantFairness";
import type Redis from "ioredis";

// ─── Mock Redis ────────────────────────────────────────────────────────────────

function makeMockRedis(evalResult: number = 1): Redis {
    return {
        eval: vi.fn().mockResolvedValue(evalResult),
    } as unknown as Redis;
}

// ─── getTenantSlotKey ─────────────────────────────────────────────────────────

describe("getTenantSlotKey", () => {
    it("returns a namespaced key for the queue and tenant", () => {
        expect(getTenantSlotKey("ai_pipeline", "tenant_abc")).toBe("ai_pipeline:active:tenant_abc");
    });

    it("uses tenantId verbatim in the key", () => {
        expect(getTenantSlotKey("ai_pipeline", "t1")).toBe("ai_pipeline:active:t1");
        expect(getTenantSlotKey("ai_pipeline", "org_xyz")).toBe("ai_pipeline:active:org_xyz");
    });

    it("uses the queueName as prefix", () => {
        expect(getTenantSlotKey("email_ingest", "t1")).toBe("email_ingest:active:t1");
        expect(getTenantSlotKey("subscriptions", "t1")).toBe("subscriptions:active:t1");
    });
});

// ─── acquireTenantSlot ────────────────────────────────────────────────────────

describe("acquireTenantSlot", () => {
    it("returns true when Lua script returns 1 (slot acquired)", async () => {
        const redis = makeMockRedis(1);
        const result = await acquireTenantSlot(redis, "ai_pipeline", "tenant_abc", 1, 600);
        expect(result).toBe(true);
    });

    it("returns false when Lua script returns 0 (tenant at max)", async () => {
        const redis = makeMockRedis(0);
        const result = await acquireTenantSlot(redis, "ai_pipeline", "tenant_abc", 1, 600);
        expect(result).toBe(false);
    });

    it("calls redis.eval with the correct key from getTenantSlotKey", async () => {
        const redis = makeMockRedis(1);
        await acquireTenantSlot(redis, "ai_pipeline", "tenant_abc", 2, 300);
        const evalCall = (redis.eval as ReturnType<typeof vi.fn>).mock.calls[0]!;
        // KEYS[1] is the second argument (after the script)
        expect(evalCall[2]).toBe(getTenantSlotKey("ai_pipeline", "tenant_abc"));
    });

    it("passes maxConcurrent and ttlSeconds as string ARGV to Lua", async () => {
        const redis = makeMockRedis(1);
        await acquireTenantSlot(redis, "ai_pipeline", "tenant_abc", 3, 120);
        const evalCall = (redis.eval as ReturnType<typeof vi.fn>).mock.calls[0]!;
        expect(evalCall[3]).toBe("3");   // ARGV[1] = maxConcurrent
        expect(evalCall[4]).toBe("120"); // ARGV[2] = ttlSeconds
    });

    it("passes numkeys=1 to eval", async () => {
        const redis = makeMockRedis(1);
        await acquireTenantSlot(redis, "ai_pipeline", "tenant_abc", 1, 600);
        const evalCall = (redis.eval as ReturnType<typeof vi.fn>).mock.calls[0]!;
        expect(evalCall[1]).toBe(1);
    });
});

// ─── releaseTenantSlot ────────────────────────────────────────────────────────

describe("releaseTenantSlot", () => {
    it("calls redis.eval with the correct key", async () => {
        const redis = makeMockRedis(0);
        await releaseTenantSlot(redis, "ai_pipeline", "tenant_abc");
        const evalCall = (redis.eval as ReturnType<typeof vi.fn>).mock.calls[0]!;
        expect(evalCall[2]).toBe(getTenantSlotKey("ai_pipeline", "tenant_abc"));
    });

    it("passes numkeys=1 to eval", async () => {
        const redis = makeMockRedis(0);
        await releaseTenantSlot(redis, "ai_pipeline", "tenant_abc");
        const evalCall = (redis.eval as ReturnType<typeof vi.fn>).mock.calls[0]!;
        expect(evalCall[1]).toBe(1);
    });

    it("resolves without error when Lua returns 0 (already at floor)", async () => {
        const redis = makeMockRedis(0);
        await expect(releaseTenantSlot(redis, "ai_pipeline", "tenant_abc")).resolves.toBeUndefined();
    });

    it("resolves without error when Lua returns positive count after DECR", async () => {
        const redis = makeMockRedis(1);
        await expect(releaseTenantSlot(redis, "ai_pipeline", "tenant_abc")).resolves.toBeUndefined();
    });
});

// ─── TTL / isolation per tenant ───────────────────────────────────────────────

describe("tenant slot isolation", () => {
    it("uses different keys for different tenants", async () => {
        const redisA = makeMockRedis(1);
        const redisB = makeMockRedis(1);

        await acquireTenantSlot(redisA, "ai_pipeline", "tenant_a", 1, 600);
        await acquireTenantSlot(redisB, "ai_pipeline", "tenant_b", 1, 600);

        const keyA = (redisA.eval as ReturnType<typeof vi.fn>).mock.calls[0]![2];
        const keyB = (redisB.eval as ReturnType<typeof vi.fn>).mock.calls[0]![2];
        expect(keyA).not.toBe(keyB);
    });
});
