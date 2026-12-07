import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";

// ─── Hoisted mocks ──────────────────────────────────────────────────────────

interface MockQueueInstance {
    name: string;
    opts: unknown;
    add: Mock;
    close: Mock;
}

const { mockQueueAdd, mockQueueInstances, mockRedisConnection } = vi.hoisted(() => {
    const mockQueueAdd = vi.fn().mockResolvedValue({});
    const mockQueueInstances: MockQueueInstance[] = [];
    const mockRedisConnection = {};
    return { mockQueueAdd, mockQueueInstances, mockRedisConnection };
});

vi.mock("bullmq", () => {
    // Use a real function so `new Queue(...)` works
    function MockQueue(name: string, opts: unknown) {
        const instance = { name, opts, add: mockQueueAdd, close: vi.fn().mockResolvedValue(undefined) };
        mockQueueInstances.push(instance);
        return instance;
    }
    function MockWorker(_name: string, _processor: unknown, _opts: unknown) {
        return {
            on: vi.fn(),
            close: vi.fn().mockResolvedValue(undefined),
            isRunning: vi.fn().mockReturnValue(true),
            opts: { concurrency: 5 },
        };
    }
    return { Queue: MockQueue, Worker: MockWorker };
});

vi.mock("../connection", () => ({
    getRedisConnection: vi.fn().mockReturnValue(mockRedisConnection),
    closeRedisConnection: vi.fn().mockResolvedValue(undefined),
}));

// ─── Import after mocks ─────────────────────────────────────────────────────

import { QueueManager } from "../QueueManager";

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function resetQueueManager(): Promise<void> {
    if (QueueManager.isInitialized()) {
        await QueueManager.shutdown();
    }
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("QueueManager — registerQueue & lazy registration", () => {
    beforeEach(async () => {
        await resetQueueManager();
        mockQueueInstances.length = 0;
        vi.clearAllMocks();
    });

    afterEach(async () => {
        await resetQueueManager();
    });

    it("registerQueue() creates a BullMQ Queue for the given name", async () => {
        await QueueManager.initialize();
        const countBeforeRegister = mockQueueInstances.length;

        QueueManager.registerQueue("test_queue");

        const newInstances = mockQueueInstances.slice(countBeforeRegister);
        expect(newInstances).toHaveLength(1);
        expect(newInstances[0].name).toBe("test_queue");
        expect(QueueManager.getQueue("test_queue")).toBeDefined();
    });

    it("registerQueue() is idempotent — calling twice does not create a duplicate", async () => {
        await QueueManager.initialize();

        QueueManager.registerQueue("test_queue");
        const countAfterFirst = mockQueueInstances.length;

        QueueManager.registerQueue("test_queue");
        const countAfterSecond = mockQueueInstances.length;

        expect(countAfterSecond).toBe(countAfterFirst);
    });

    it("addJob() auto-registers an unknown queue before adding the job", async () => {
        await QueueManager.initialize();

        await QueueManager.addJob("lazy_queue", "test-job", { tenantId: "t1" });

        expect(QueueManager.getQueue("lazy_queue")).toBeDefined();
        expect(mockQueueAdd).toHaveBeenCalledWith(
            "test-job",
            { tenantId: "t1" },
            expect.any(Object),
        );
    });

    it("addRecurringJob() auto-registers an unknown queue before adding the job", async () => {
        await QueueManager.initialize();

        await QueueManager.addRecurringJob("recurring_queue", "cron-job", { tenantId: "t1" }, "0 * * * *");

        expect(QueueManager.getQueue("recurring_queue")).toBeDefined();
        expect(mockQueueAdd).toHaveBeenCalledWith(
            "cron-job",
            { tenantId: "t1" },
            expect.objectContaining({ repeat: { pattern: "0 * * * *" } }),
        );
    });

    it("registerQueue() throws if queue system is not initialized", () => {
        expect(() => QueueManager.registerQueue("fail_queue")).toThrow(
            "Queue system not initialized",
        );
    });
});

// ─── readJobField ────────────────────────────────────────────────────────────

import { readJobField } from "../QueueManager";

describe("readJobField", () => {
    const hex = "507f1f77bcf86cd799439011";
    const objectIdLike = { toString: () => hex };

    it("passes string values through", () => {
        expect(readJobField({ tenantId: "t1" }, "tenantId")).toBe("t1");
    });

    it("converts ObjectId-like values to their string form", () => {
        expect(readJobField({ tenantId: objectIdLike }, "tenantId")).toBe(hex);
    });

    it("converts a populated doc via its _id", () => {
        expect(readJobField({ tenantId: { _id: objectIdLike } }, "tenantId")).toBe(hex);
    });

    it("drops values that do not convert to a valid ObjectId string", () => {
        expect(readJobField({ tenantId: 42 }, "tenantId")).toBeUndefined();
        expect(readJobField({ tenantId: {} }, "tenantId")).toBeUndefined();
        expect(readJobField({ tenantId: { toString: () => "nope" } }, "tenantId")).toBeUndefined();
        expect(readJobField({ tenantId: null }, "tenantId")).toBeUndefined();
        expect(readJobField({}, "tenantId")).toBeUndefined();
        expect(readJobField("not-a-record", "tenantId")).toBeUndefined();
    });
});
