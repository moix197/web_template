import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { InlineQueueDriver, isCronDueInWindow } from "../inlineDriver";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeJobData(overrides: Record<string, any> = {}) {
    return { tenantId: "tenant_1", type: "TEST", ...overrides };
}

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
}

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

// ─── addJob ──────────────────────────────────────────────────────────────────

describe("InlineQueueDriver.addJob", () => {
    it("runs the registered processor with a job-shaped object", async () => {
        const driver = new InlineQueueDriver();
        const processor = vi.fn().mockResolvedValue(undefined);
        driver.registerProcessor("emails", processor);

        await driver.addJob("emails", "send-custom", makeJobData(), { jobId: "job_1" });

        expect(processor).toHaveBeenCalledTimes(1);
        const job = processor.mock.calls[0][0];
        expect(job).toEqual(
            expect.objectContaining({
                id: "job_1",
                name: "send-custom",
                data: makeJobData(),
                queueName: "emails",
                attemptsMade: 0,
            })
        );
        await expect(job.updateProgress(50)).resolves.toBeUndefined();
        await expect(job.moveToDelayed(Date.now() + 1000)).resolves.toBeUndefined();
    });

    it("throws when no processor is registered for the queue", async () => {
        const driver = new InlineQueueDriver();
        await expect(driver.addJob("unknown", "job", makeJobData())).rejects.toThrow(
            'No processor registered for queue "unknown"'
        );
    });

    it("does not propagate processor failures to the enqueuer (logs instead)", async () => {
        const driver = new InlineQueueDriver();
        const processor = vi.fn().mockRejectedValue(new Error("processing failed"));
        driver.registerProcessor("emails", processor);

        await expect(driver.addJob("emails", "send", makeJobData())).resolves.toBeUndefined();
        expect(console.error).toHaveBeenCalled();
    });

    it("skips a duplicate jobId while the first run is still in flight", async () => {
        const driver = new InlineQueueDriver();
        const gate = deferred();
        const processor = vi.fn().mockImplementation(() => gate.promise);
        driver.registerProcessor("email_ingest", processor);

        const first = driver.addJob("email_ingest", "ingest", makeJobData(), { jobId: "email_ingest_1" });
        await driver.addJob("email_ingest", "ingest", makeJobData(), { jobId: "email_ingest_1" });
        gate.resolve();
        await first;

        expect(processor).toHaveBeenCalledTimes(1);
    });

    it("allows the same jobId again once the previous run finished", async () => {
        const driver = new InlineQueueDriver();
        const processor = vi.fn().mockResolvedValue(undefined);
        driver.registerProcessor("email_ingest", processor);

        await driver.addJob("email_ingest", "ingest", makeJobData(), { jobId: "same" });
        await driver.addJob("email_ingest", "ingest", makeJobData(), { jobId: "same" });

        expect(processor).toHaveBeenCalledTimes(2);
    });

    it("ignores delay and warns when it is large", async () => {
        const driver = new InlineQueueDriver();
        const processor = vi.fn().mockResolvedValue(undefined);
        driver.registerProcessor("emails", processor);

        await driver.addJob("emails", "send", makeJobData(), { delay: 5 * 60_000 });

        expect(processor).toHaveBeenCalledTimes(1);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("Ignoring delay"));
    });

    it("hands the task to the defer hook and returns without running it", async () => {
        const driver = new InlineQueueDriver();
        const processor = vi.fn().mockResolvedValue(undefined);
        const tasks: Array<() => Promise<void>> = [];
        driver.registerProcessor("emails", processor);
        driver.setDefer((task) => {
            tasks.push(task);
            return true;
        });

        await driver.addJob("emails", "send", makeJobData());
        expect(processor).not.toHaveBeenCalled();

        await tasks[0]();
        expect(processor).toHaveBeenCalledTimes(1);
    });

    it("runs the job awaited when the defer hook declines", async () => {
        const driver = new InlineQueueDriver();
        const processor = vi.fn().mockResolvedValue(undefined);
        driver.registerProcessor("emails", processor);
        driver.setDefer(() => false);

        await driver.addJob("emails", "send", makeJobData());

        expect(processor).toHaveBeenCalledTimes(1);
    });
});

// ─── Recurring jobs ──────────────────────────────────────────────────────────

describe("isCronDueInWindow", () => {
    const end = new Date("2026-03-25T12:10:00");
    const start = new Date(end.getTime() - 5 * 60_000);

    it("is due when an occurrence falls in (start, end]", () => {
        expect(isCronDueInWindow("*/5 * * * *", start, end)).toBe(true);
    });

    it("excludes an occurrence exactly at the window start", () => {
        expect(isCronDueInWindow("5 * * * *", start, end)).toBe(false);
    });

    it("is not due when the next occurrence is after the window", () => {
        expect(isCronDueInWindow("0 * * * *", start, end)).toBe(false);
    });

    it("throws on an invalid pattern", () => {
        expect(() => isCronDueInWindow("not a cron", start, end)).toThrow();
    });
});

describe("InlineQueueDriver.runDueRecurringJobs", () => {
    function setup() {
        const driver = new InlineQueueDriver();
        const subscriptions = vi.fn().mockResolvedValue(undefined);
        const aiPipeline = vi.fn().mockResolvedValue(undefined);
        driver.registerProcessor("subscriptions", subscriptions);
        driver.registerProcessor("ai_pipeline", aiPipeline);
        return { driver, subscriptions, aiPipeline };
    }

    it("runs only jobs whose schedule fired in the window", async () => {
        const { driver, subscriptions, aiPipeline } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "cancel-expired", data: { jobType: "cancel-expired", tenantId: "sys" }, cronPattern: "*/15 * * * *" });
        driver.addRecurringJob({ queueName: "ai_pipeline", jobName: "ai-email-cleanup", data: { jobType: "ai-email-cleanup" }, cronPattern: "0 3 * * *" });

        const results = await driver.runDueRecurringJobs(new Date("2026-03-25T12:15:20"), 5);

        expect(subscriptions).toHaveBeenCalledTimes(1);
        expect(subscriptions.mock.calls[0][0]).toEqual(
            expect.objectContaining({ name: "cancel-expired", data: expect.objectContaining({ jobType: "cancel-expired" }) })
        );
        expect(aiPipeline).not.toHaveBeenCalled();
        expect(results).toEqual([{ queueName: "subscriptions", jobName: "cancel-expired", status: "completed" }]);
    });

    it("floors now to the minute so a few seconds of scheduler jitter still matches", async () => {
        const { driver, subscriptions } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "job", data: {}, cronPattern: "*/5 * * * *" });

        await driver.runDueRecurringJobs(new Date("2026-03-25T12:05:45"), 5);

        expect(subscriptions).toHaveBeenCalledTimes(1);
    });

    it("a daily window catches every job scheduled in the last 24h once", async () => {
        const { driver, subscriptions, aiPipeline } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "every-15", data: {}, cronPattern: "*/15 * * * *" });
        driver.addRecurringJob({ queueName: "ai_pipeline", jobName: "daily", data: {}, cronPattern: "0 3 * * *" });

        const results = await driver.runDueRecurringJobs(new Date("2026-03-25T04:00:00"), 1440);

        expect(subscriptions).toHaveBeenCalledTimes(1);
        expect(aiPipeline).toHaveBeenCalledTimes(1);
        expect(results).toHaveLength(2);
    });

    it("reports a failed job without stopping the others", async () => {
        const { driver, subscriptions, aiPipeline } = setup();
        subscriptions.mockRejectedValue(new Error("db down"));
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "a", data: {}, cronPattern: "*/5 * * * *" });
        driver.addRecurringJob({ queueName: "ai_pipeline", jobName: "b", data: {}, cronPattern: "*/5 * * * *" });

        const results = await driver.runDueRecurringJobs(new Date("2026-03-25T12:05:00"), 5);

        expect(aiPipeline).toHaveBeenCalledTimes(1);
        expect(results).toEqual(
            expect.arrayContaining([
                { queueName: "subscriptions", jobName: "a", status: "failed", error: "db down" },
                { queueName: "ai_pipeline", jobName: "b", status: "completed" },
            ])
        );
    });

    it("skips due jobs whose queue has no processor", async () => {
        const { driver } = setup();
        driver.addRecurringJob({ queueName: "scheduled", jobName: "digest", data: {}, cronPattern: "*/5 * * * *" });

        const results = await driver.runDueRecurringJobs(new Date("2026-03-25T12:05:00"), 5);

        expect(results).toEqual([
            { queueName: "scheduled", jobName: "digest", status: "skipped", error: "No processor registered" },
        ]);
    });

    it("reports invalid cron patterns as failed", async () => {
        const { driver, subscriptions } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "bad", data: {}, cronPattern: "nope" });

        const results = await driver.runDueRecurringJobs(new Date("2026-03-25T12:05:00"), 5);

        expect(subscriptions).not.toHaveBeenCalled();
        expect(results[0]).toEqual(expect.objectContaining({ jobName: "bad", status: "failed" }));
    });

    it("re-registering a job replaces the definition; removeRecurringJobs clears a queue", () => {
        const { driver } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "a", data: {}, cronPattern: "*/5 * * * *" });
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "a", data: {}, cronPattern: "0 * * * *" });
        driver.addRecurringJob({ queueName: "ai_pipeline", jobName: "b", data: {}, cronPattern: "0 * * * *" });

        expect(driver.getRecurringJobs()).toHaveLength(2);
        expect(driver.removeRecurringJobs("subscriptions")).toBe(1);
        expect(driver.getRecurringJobs()).toEqual([expect.objectContaining({ jobName: "b" })]);
    });
});
