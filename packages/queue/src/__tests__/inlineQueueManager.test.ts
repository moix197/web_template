import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Hoisted mocks ──────────────────────────────────────────────────────────

const { mockGetRedisConnection } = vi.hoisted(() => ({
    mockGetRedisConnection: vi.fn().mockReturnValue({ eval: vi.fn().mockResolvedValue(1) }),
}));

vi.mock("bullmq", () => ({
    Queue: vi.fn(() => {
        throw new Error("BullMQ Queue must not be created in inline mode");
    }),
    Worker: vi.fn(() => {
        throw new Error("BullMQ Worker must not be created in inline mode");
    }),
}));

vi.mock("../connection", () => ({
    getRedisConnection: mockGetRedisConnection,
    closeRedisConnection: vi.fn().mockResolvedValue(undefined),
}));

import { QueueManager } from "../QueueManager";
import { getTenantFairnessRedis, acquireTenantSlot, releaseTenantSlot } from "../tenantFairness";
import { getRedisOptionsFromEnv } from "../config";

beforeEach(async () => {
    vi.stubEnv("QUEUE_DRIVER", "inline");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    await QueueManager.shutdown();
    mockGetRedisConnection.mockClear();
});

afterEach(async () => {
    await QueueManager.shutdown();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

// ─── QueueManager with QUEUE_DRIVER=inline ──────────────────────────────────

describe("QueueManager — inline driver", () => {
    it("reports the inline driver and is usable without initialize()", () => {
        expect(QueueManager.getDriver()).toBe("inline");
        expect(QueueManager.isInitialized()).toBe(true);
    });

    it("initialize() does not open a Redis connection", async () => {
        await QueueManager.initialize();
        expect(mockGetRedisConnection).not.toHaveBeenCalled();
    });

    it("addJob() runs the processor registered via registerWorker()", async () => {
        const processor = vi.fn().mockResolvedValue(undefined);
        QueueManager.registerWorker("emails", processor, 10);

        await QueueManager.addJob("emails", "send-custom", { tenantId: "t1" });

        expect(processor).toHaveBeenCalledWith(
            expect.objectContaining({ name: "send-custom", data: { tenantId: "t1" } })
        );
        expect(QueueManager.getWorkerStatus()).toEqual([
            { name: "emails", running: true, processing: 0, concurrency: 1 },
        ]);
    });

    it("addRecurringJob() stores the job and runDueRecurringJobs() executes it", async () => {
        const processor = vi.fn().mockResolvedValue(undefined);
        QueueManager.registerWorker("subscriptions", processor);
        await QueueManager.addRecurringJob("subscriptions", "cancel-expired", { jobType: "cancel-expired" }, "*/15 * * * *");

        const results = await QueueManager.runDueRecurringJobs(new Date("2026-03-25T12:15:00"), 5);

        expect(results).toEqual([
            expect.objectContaining({ queueName: "subscriptions", jobName: "cancel-expired", status: "completed" }),
        ]);
        expect(processor).toHaveBeenCalledTimes(1);
    });

    it("removeAllRepeatingJobs() clears stored recurring jobs for the queue", async () => {
        await QueueManager.addRecurringJob("scheduled", "digest", {}, "0 0 * * *");
        await expect(QueueManager.removeAllRepeatingJobs("scheduled")).resolves.toBe(1);
        expect(QueueManager.getInlineRecurringJobs()).toEqual([]);
    });

    it("runDueRecurringJobs() throws in bullmq mode", async () => {
        vi.stubEnv("QUEUE_DRIVER", "bullmq");
        await expect(QueueManager.runDueRecurringJobs()).rejects.toThrow("QUEUE_DRIVER=inline");
    });
});

// ─── Tenant fairness bypass ─────────────────────────────────────────────────

describe("tenant fairness — inline bypass", () => {
    it("getTenantFairnessRedis() returns null in inline mode without touching Redis", () => {
        expect(getTenantFairnessRedis()).toBeNull();
        expect(mockGetRedisConnection).not.toHaveBeenCalled();
    });

    it("getTenantFairnessRedis() returns the shared connection in bullmq mode", () => {
        vi.stubEnv("QUEUE_DRIVER", "bullmq");
        expect(getTenantFairnessRedis()).not.toBeNull();
        expect(mockGetRedisConnection).toHaveBeenCalledTimes(1);
    });

    it("acquireTenantSlot(null) always grants the slot; releaseTenantSlot(null) is a no-op", async () => {
        await expect(acquireTenantSlot(null, "ai_pipeline", "t1", 1, 600)).resolves.toBe(true);
        await expect(releaseTenantSlot(null, "ai_pipeline", "t1")).resolves.toBeUndefined();
    });
});

// ─── REDIS_URL parsing ──────────────────────────────────────────────────────

describe("getRedisOptionsFromEnv", () => {
    it("parses a rediss:// URL into TLS options with credentials", () => {
        vi.stubEnv("REDIS_URL", "rediss://default:p%40ss@eu1-example.upstash.io:6380/2");
        expect(getRedisOptionsFromEnv()).toEqual({
            host: "eu1-example.upstash.io",
            port: 6380,
            username: "default",
            password: "p@ss",
            db: 2,
            tls: {},
        });
    });

    it("parses a plain redis:// URL without TLS", () => {
        vi.stubEnv("REDIS_URL", "redis://localhost:6379");
        expect(getRedisOptionsFromEnv()).toEqual({ host: "localhost", port: 6379 });
    });

    it("falls back to REDIS_HOST/REDIS_PORT when REDIS_URL is unset", () => {
        vi.stubEnv("REDIS_URL", "");
        vi.stubEnv("REDIS_HOST", "redis-host");
        vi.stubEnv("REDIS_PORT", "6390");
        expect(getRedisOptionsFromEnv()).toEqual({ host: "redis-host", port: 6390 });
    });
});
