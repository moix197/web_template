import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Fake BullMQ Queue (no Redis) ───────────────────────────────────────────

interface FakeRepeatEntry {
    key: string;
    name: string;
}

const fake = vi.hoisted(() => ({
    constructed: [] as string[],
    entries: [] as FakeRepeatEntry[],
    add: vi.fn(),
    upsertJobScheduler: vi.fn(),
    getJobSchedulers: vi.fn(),
    removeJobScheduler: vi.fn(),
    getRepeatableJobs: vi.fn(),
    removeRepeatableByKey: vi.fn(),
    close: vi.fn(),
}));

vi.mock("bullmq", () => {
    function FakeQueue(name: string) {
        fake.constructed.push(name);
        return {
            name,
            add: fake.add,
            upsertJobScheduler: fake.upsertJobScheduler,
            getJobSchedulers: fake.getJobSchedulers,
            removeJobScheduler: fake.removeJobScheduler,
            getRepeatableJobs: fake.getRepeatableJobs,
            removeRepeatableByKey: fake.removeRepeatableByKey,
            close: fake.close,
        };
    }
    return { Queue: FakeQueue, Worker: vi.fn() };
});

vi.mock("../connection", () => ({
    getRedisConnection: vi.fn().mockReturnValue({}),
    closeRedisConnection: vi.fn().mockResolvedValue(undefined),
}));

import { QueueManager } from "../QueueManager";

// Legacy `queue.add(name, data, { repeat })` entries are keyed by an md5 hash;
// job schedulers share the same Redis set, keyed by their id (= job name).
const LEGACY_X: FakeRepeatEntry = { key: "3f2a9c0e8b7d6a5f4e3d2c1b0a998877", name: "x" };
const SCHEDULER_Y: FakeRepeatEntry = { key: "y", name: "y" };

function resetFakes(entries: FakeRepeatEntry[]): void {
    fake.constructed.length = 0;
    fake.entries = [...entries];
    vi.clearAllMocks();
    fake.upsertJobScheduler.mockResolvedValue({});
    fake.close.mockResolvedValue(undefined);
    fake.getRepeatableJobs.mockImplementation(async () => [...fake.entries]);
    fake.getJobSchedulers.mockImplementation(async () => [...fake.entries]);
    fake.removeRepeatableByKey.mockImplementation(async (key: string) => {
        fake.entries = fake.entries.filter((e) => e.key !== key);
        return true;
    });
    fake.removeJobScheduler.mockImplementation(async (key: string) => {
        fake.entries = fake.entries.filter((e) => e.key !== key);
        return true;
    });
}

async function resetQueueManager(): Promise<void> {
    if (QueueManager.isInitialized()) await QueueManager.shutdown();
}

describe("QueueManager recurring jobs: BullMQ job schedulers", () => {
    beforeEach(async () => {
        delete process.env.QUEUE_DRIVER;
        await resetQueueManager();
        resetFakes([]);
        await QueueManager.initialize();
    });

    afterEach(async () => {
        await resetQueueManager();
    });

    it("upserts one scheduler per key (UTC cron) and never adds a repeat job", async () => {
        await QueueManager.addRecurringJob("q", "x", { tenantId: "t1" }, "*/15 * * * *");
        await QueueManager.addRecurringJob("q", "x", { tenantId: "t1" }, "*/15 * * * *");

        expect(fake.upsertJobScheduler).toHaveBeenCalledTimes(2);
        for (const call of fake.upsertJobScheduler.mock.calls) {
            expect(call).toEqual([
                "x",
                { pattern: "*/15 * * * *", tz: "UTC" },
                {
                    name: "x",
                    data: { tenantId: "t1" },
                    opts: { removeOnComplete: true, removeOnFail: { count: 5 } },
                },
            ]);
        }
        expect(fake.add).not.toHaveBeenCalled();
    });

    it("removes a legacy repeatable for the key once, and leaves schedulers alone", async () => {
        resetFakes([LEGACY_X, SCHEDULER_Y]);

        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");

        expect(fake.removeRepeatableByKey).toHaveBeenCalledTimes(1);
        expect(fake.removeRepeatableByKey).toHaveBeenCalledWith(LEGACY_X.key);
        expect(fake.getRepeatableJobs).toHaveBeenCalledTimes(1);
        expect(fake.removeJobScheduler).not.toHaveBeenCalled();
        expect(fake.entries).toEqual([SCHEDULER_Y]);
    });

    it("removeAllRepeatingJobs removes legacy repeatables and schedulers, then skips the sweep", async () => {
        resetFakes([LEGACY_X, SCHEDULER_Y]);

        const removed = await QueueManager.removeAllRepeatingJobs("q");
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");

        expect(removed).toBe(2);
        expect(fake.removeRepeatableByKey).toHaveBeenCalledTimes(1);
        expect(fake.removeRepeatableByKey).toHaveBeenCalledWith(LEGACY_X.key);
        expect(fake.removeJobScheduler).toHaveBeenCalledTimes(1);
        expect(fake.removeJobScheduler).toHaveBeenCalledWith("y");
        expect(fake.getRepeatableJobs).toHaveBeenCalledTimes(1);
        expect(fake.entries).toEqual([]);
    });

    it("throws when the upsert fails", async () => {
        fake.upsertJobScheduler.mockRejectedValueOnce(new Error("redis down"));

        await expect(QueueManager.addRecurringJob("q", "x", {}, "0 * * * *")).rejects.toThrow("redis down");
    });

    it("does not upsert when the legacy sweep fails, and retries the sweep next time", async () => {
        resetFakes([LEGACY_X]);
        fake.getRepeatableJobs.mockRejectedValueOnce(new Error("redis down"));

        await expect(QueueManager.addRecurringJob("q", "x", {}, "0 * * * *")).rejects.toThrow("redis down");
        expect(fake.upsertJobScheduler).not.toHaveBeenCalled();

        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");
        expect(fake.removeRepeatableByKey).toHaveBeenCalledWith(LEGACY_X.key);
        expect(fake.upsertJobScheduler).toHaveBeenCalledTimes(1);
    });

    it("sweeps again after shutdown and re-initialize", async () => {
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");
        await QueueManager.shutdown();
        await QueueManager.initialize();
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");

        expect(fake.getRepeatableJobs).toHaveBeenCalledTimes(2);
    });
});

describe("QueueManager recurring jobs: inline driver", () => {
    beforeEach(async () => {
        await resetQueueManager();
        process.env.QUEUE_DRIVER = "inline";
        resetFakes([LEGACY_X]);
    });

    afterEach(async () => {
        await resetQueueManager();
        delete process.env.QUEUE_DRIVER;
    });

    it("makes no BullMQ calls", async () => {
        await QueueManager.initialize();
        await QueueManager.removeAllRepeatingJobs("q");
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");

        expect(fake.constructed).toEqual([]);
        for (const fn of [fake.add, fake.upsertJobScheduler, fake.getJobSchedulers, fake.removeJobScheduler, fake.getRepeatableJobs, fake.removeRepeatableByKey]) {
            expect(fn).not.toHaveBeenCalled();
        }
        expect(QueueManager.getInlineRecurringJobs()).toHaveLength(1);
    });
});
