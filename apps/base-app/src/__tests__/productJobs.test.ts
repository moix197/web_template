import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductServerSettings } from "@moix197/helpers";

const m = vi.hoisted(() => ({ serverSettings: {} as ProductServerSettings }));
vi.mock("@moix197/product/server", () => ({ serverSettings: m.serverSettings }));
vi.mock("@/data/models/models", () => ({ basicModels: { visits: { modelName: "visits" } } }));

const SYSTEM = "64b000000000000000000009";
const NOON = new Date("2026-12-24T12:00:00Z");
const job = (run = vi.fn(async () => undefined), change = {}) => ({ name: "visit-reminders", schedule: "0 12 * * *", run, ...change });

async function load(jobs: ProductServerSettings["jobs"]) {
    vi.resetModules();
    Object.assign(m.serverSettings, { jobs });
    const { QueueManager } = await import("@moix197/queue/server");
    QueueManager.setRecurringRunClaim(null); // shared by the whole process
    return { QueueManager, ...(await import("@/config/productJobs")) };
}

beforeEach(() => {
    vi.stubEnv("QUEUE_DRIVER", "inline");
    for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("product jobs", () => {
    it("an app without jobs registers nothing and lists no queue", async () => {
        const { QueueManager, initializeProductJobs, productQueueNames } = await load(undefined);
        await initializeProductJobs(SYSTEM);
        expect(QueueManager.getWorkerStatus()).toEqual([]);
        expect(productQueueNames()).toEqual([]);
    });

    it("runs when due, once per occurrence, with the data models", async () => {
        const run = vi.fn(async () => undefined);
        const { QueueManager, initializeProductJobs, productQueueNames } = await load([job(run)]);
        const claimed = new Set<string>();
        QueueManager.setRecurringRunClaim(async (key, at) => !claimed.has(key + at.getTime()) && Boolean(claimed.add(key + at.getTime())));
        await initializeProductJobs(SYSTEM);
        expect(productQueueNames()).toEqual(["product_jobs"]);

        const results = await Promise.all([QueueManager.runDueRecurringJobs(NOON), QueueManager.runDueRecurringJobs(NOON)]);
        expect(results.flat()).toEqual([expect.objectContaining({ queueName: "product_jobs", jobName: "visit-reminders", status: "completed" })]);
        expect(run).toHaveBeenCalledTimes(1);
        const [context] = run.mock.calls[0] as unknown as [{ model: (name: string) => unknown }];
        expect(context.model("visits")).toEqual({ modelName: "visits" });
        expect(() => context.model("toString")).toThrow(/no data model "toString"/);

        expect(await QueueManager.runDueRecurringJobs(new Date("2026-12-24T09:00:00Z"))).toEqual([]);
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("one that fails is reported and does not stop the others", async () => {
        const other = vi.fn(async () => undefined);
        const failing = vi.fn(async () => Promise.reject(new Error("boom")));
        const { QueueManager, initializeProductJobs } = await load([job(failing), job(other, { name: "other" })]);
        await initializeProductJobs(SYSTEM);
        const results = await QueueManager.runDueRecurringJobs(NOON);
        expect(results.map(({ jobName, status }) => [jobName, status])).toEqual([["visit-reminders", "failed"], ["other", "completed"]]);
        expect(other).toHaveBeenCalledTimes(1);
    });

    it("one that cannot be registered does not take the others with it", async () => {
        const other = vi.fn(async () => undefined);
        const { QueueManager, initializeProductJobs } = await load([job(), job(other, { name: "other" })]);
        await QueueManager.removeAllRepeatingJobs("product_jobs"); // an earlier test's
        vi.spyOn(QueueManager, "removeAllRepeatingJobs").mockRejectedValueOnce(new Error("redis down"));
        vi.spyOn(QueueManager, "addRecurringJob").mockRejectedValueOnce(new Error("redis down"));
        await initializeProductJobs(SYSTEM);
        const results = await QueueManager.runDueRecurringJobs(NOON);
        expect(results.map(({ jobName }) => jobName)).toEqual(["other"]);
        expect(console.error).toHaveBeenCalledTimes(2);
    });

    it.each([
        ["a schedule that is not cron", [job(undefined, { schedule: "every day" })], /"every day" is not a cron schedule/],
        ["a schedule with four parts, which the parser would complete", [job(undefined, { schedule: "0 6 * *" })], /is not a cron schedule/],
        ["a schedule with seconds", [job(undefined, { schedule: "0 0 6 * * *" })], /is not a cron schedule/],
        ["a named schedule", [job(undefined, { schedule: "@daily" })], /is not a cron schedule/],
        ["an empty schedule", [job(undefined, { schedule: "" })], /is not a cron schedule/],
        ["two of the same name", [job(), job()], /used twice/],
        ["a name with other characters", [job(undefined, { name: "a:b" })], /lowercase words/],
    ])("startup stops on %s", async (_name, jobs, message) => {
        await expect(load(jobs)).rejects.toThrow(message);
    });
});
