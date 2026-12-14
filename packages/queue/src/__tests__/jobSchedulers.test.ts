import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Fake BullMQ Queue (no Redis) ───────────────────────────────────────────

// One member of BullMQ's shared `repeat` set: `scheduler` = has job scheduler
// metadata (the `ic` field bullmq checks in `isJobScheduler`).
interface FakeRepeatEntry {
    key: string;
    name: string;
    scheduler: boolean;
}

// A pending delayed job; `repeatJobKey` links it to its repeat-set entry.
interface FakeDelayedJob {
    id: string;
    repeatJobKey?: string;
}

const fake = vi.hoisted(() => ({
    constructed: [] as string[],
    entries: [] as FakeRepeatEntry[],
    add: vi.fn(),
    upsertJobScheduler: vi.fn(),
    getJobSchedulers: vi.fn(),
    removeJobScheduler: vi.fn(),
    getJobSchedulersRange: vi.fn(),
    isJobScheduler: vi.fn(),
    delayed: [] as FakeDelayedJob[],
    getDelayed: vi.fn(),
    remove: vi.fn(),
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
            getBackend: () => ({
                getJobSchedulersRange: fake.getJobSchedulersRange,
                isJobScheduler: fake.isJobScheduler,
            }),
            getDelayed: fake.getDelayed,
            remove: fake.remove,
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

// Legacy `queue.add(name, data, { repeat })` entries are keyed by an md5 hash
// (very old ones by `name:jobId:endDate:tz:pattern`, on which bullmq 6
// `getJobSchedulers()` throws); job schedulers share the same Redis set, keyed
// by their id (= job name).
const LEGACY_X: FakeRepeatEntry = { key: "3f2a9c0e8b7d6a5f4e3d2c1b0a998877", name: "x", scheduler: false };
const LEGACY_COLON: FakeRepeatEntry = { key: "z::::0 * * * *", name: "z", scheduler: false };
const SCHEDULER_Y: FakeRepeatEntry = { key: "y", name: "y", scheduler: true };

function resetFakes(entries: FakeRepeatEntry[], delayed: FakeDelayedJob[] = []): void {
    fake.constructed.length = 0;
    fake.entries = [...entries];
    fake.delayed = [...delayed];
    vi.clearAllMocks();
    fake.upsertJobScheduler.mockResolvedValue({});
    fake.close.mockResolvedValue(undefined);
    fake.getJobSchedulersRange.mockImplementation(async () => fake.entries.flatMap((e, i) => [e.key, String(i)]));
    // BullMQ ranges are inclusive; end -1 means "to the end".
    fake.getDelayed.mockImplementation(async (start = 0, end = -1) =>
        fake.delayed.slice(start, end === -1 ? undefined : end + 1)
    );
    fake.remove.mockImplementation(async (id: string) => {
        fake.delayed = fake.delayed.filter((j) => j.id !== id);
        return 1;
    });
    fake.isJobScheduler.mockImplementation(async (key: string) => fake.entries.some((e) => e.key === key && e.scheduler));
    fake.getJobSchedulers.mockImplementation(async () => {
        const legacy = fake.entries.find((e) => e.key.includes(":"));
        if (legacy) throw new Error(`Legacy repeatable job metadata is not supported in BullMQ v6 (key: "${legacy.key}")`);
        return fake.entries.map(({ key, name }) => ({ key, name }));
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

        expect(fake.removeJobScheduler).toHaveBeenCalledTimes(1);
        expect(fake.removeJobScheduler).toHaveBeenCalledWith(LEGACY_X.key);
        expect(fake.getJobSchedulersRange).toHaveBeenCalledTimes(1);
        expect(fake.entries).toEqual([SCHEDULER_Y]);
    });

    it("removeAllRepeatingJobs removes legacy repeatables and schedulers, then skips the sweep", async () => {
        resetFakes([LEGACY_X, SCHEDULER_Y]);

        const removed = await QueueManager.removeAllRepeatingJobs("q");
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");

        expect(removed).toBe(2);
        expect(fake.removeJobScheduler).toHaveBeenCalledTimes(2);
        expect(fake.removeJobScheduler).toHaveBeenNthCalledWith(1, LEGACY_X.key);
        expect(fake.removeJobScheduler).toHaveBeenNthCalledWith(2, "y");
        expect(fake.getJobSchedulersRange).toHaveBeenCalledTimes(1);
        expect(fake.entries).toEqual([]);
    });

    it("removes old colon-format legacy keys that bullmq 6 getJobSchedulers() rejects", async () => {
        resetFakes([LEGACY_COLON, SCHEDULER_Y]);

        const removed = await QueueManager.removeAllRepeatingJobs("q");

        expect(removed).toBe(2);
        expect(fake.removeJobScheduler).toHaveBeenNthCalledWith(1, LEGACY_COLON.key);
        expect(fake.entries).toEqual([]);
    });

    it("removes a legacy key's pending delayed job once, so it never runs next to the scheduler", async () => {
        const legacyNext: FakeDelayedJob = { id: "repeat:9a8b7c:1700000000000", repeatJobKey: LEGACY_COLON.key };
        const schedulerNext: FakeDelayedJob = { id: "repeat:y:1700000000000", repeatJobKey: "y" };
        const plain: FakeDelayedJob = { id: "42" };
        resetFakes([LEGACY_COLON, SCHEDULER_Y], [legacyNext, schedulerNext, plain]);

        await QueueManager.addRecurringJob("q", "z", {}, "0 * * * *");
        await QueueManager.addRecurringJob("q", "z", {}, "0 * * * *");

        expect(fake.remove).toHaveBeenCalledTimes(1);
        expect(fake.remove).toHaveBeenCalledWith(legacyNext.id);
        expect(fake.delayed).toEqual([schedulerNext, plain]);
    });

    it("pages the delayed set in batches of 500 and removes a legacy match beyond the first page", async () => {
        const plain = Array.from({ length: 1000 }, (_, i): FakeDelayedJob => ({ id: String(i) }));
        const legacyNext: FakeDelayedJob = { id: "repeat:9a8b7c:1700000000000", repeatJobKey: LEGACY_COLON.key };
        const delayed = [...plain.slice(0, 700), legacyNext, ...plain.slice(700)];
        resetFakes([LEGACY_COLON], delayed);

        await QueueManager.removeAllRepeatingJobs("q");

        expect(fake.getDelayed.mock.calls).toEqual([[0, 499], [500, 999], [1000, 1499]]);
        expect(fake.remove).toHaveBeenCalledTimes(1);
        expect(fake.remove).toHaveBeenCalledWith(legacyNext.id);
        expect(fake.delayed).toEqual(plain);
    });

    it("skips the delayed-job scan when no legacy key exists", async () => {
        resetFakes([SCHEDULER_Y], [{ id: "42" }]);

        await QueueManager.addRecurringJob("q", "y", {}, "0 * * * *");

        expect(fake.getDelayed).not.toHaveBeenCalled();
        expect(fake.remove).not.toHaveBeenCalled();
    });

    it("throws when the upsert fails", async () => {
        fake.upsertJobScheduler.mockRejectedValueOnce(new Error("redis down"));

        await expect(QueueManager.addRecurringJob("q", "x", {}, "0 * * * *")).rejects.toThrow("redis down");
    });

    it("does not upsert when the legacy sweep fails, and retries the sweep next time", async () => {
        resetFakes([LEGACY_X]);
        fake.getJobSchedulersRange.mockRejectedValueOnce(new Error("redis down"));

        await expect(QueueManager.addRecurringJob("q", "x", {}, "0 * * * *")).rejects.toThrow("redis down");
        expect(fake.upsertJobScheduler).not.toHaveBeenCalled();

        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");
        expect(fake.removeJobScheduler).toHaveBeenCalledWith(LEGACY_X.key);
        expect(fake.upsertJobScheduler).toHaveBeenCalledTimes(1);
    });

    it("sweeps again after shutdown and re-initialize", async () => {
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");
        await QueueManager.shutdown();
        await QueueManager.initialize();
        await QueueManager.addRecurringJob("q", "x", {}, "0 * * * *");

        expect(fake.getJobSchedulersRange).toHaveBeenCalledTimes(2);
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
        for (const fn of [fake.add, fake.upsertJobScheduler, fake.getJobSchedulers, fake.removeJobScheduler, fake.getJobSchedulersRange, fake.isJobScheduler, fake.getDelayed, fake.remove]) {
            expect(fn).not.toHaveBeenCalled();
        }
        expect(QueueManager.getInlineRecurringJobs()).toHaveLength(1);
    });
});
