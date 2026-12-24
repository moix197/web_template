import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { InlineQueueDriver, getLatestOccurrenceInWindow } from "../inlineDriver";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeJobData(overrides: Record<string, unknown> = {}) {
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
        const job = processor.mock.calls[0]![0];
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

    it("logs a failure with job id, name and attempt but never the job payload", async () => {
        const driver = new InlineQueueDriver();
        driver.registerProcessor("emails", vi.fn().mockRejectedValue(new Error("smtp down")));
        const marker = "PAYLOAD_MARKER_magic-link-token";

        await driver.addJob("emails", "send-verification", makeJobData({ magicLink: marker, to: "a@b.com" }), {
            jobId: "job_9",
        });

        const logged = vi.mocked(console.error).mock.calls.flat().map(String).join(" ");
        expect(logged).toContain("job_9");
        expect(logged).toContain("send-verification");
        expect(logged).toContain("attempt 1");
        expect(logged).not.toContain(marker);
        expect(logged).not.toContain("a@b.com");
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

        await tasks[0]!();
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

const at = (time: string) => new Date(`2026-03-25T${time}`);

describe("getLatestOccurrenceInWindow", () => {
    const start = at("12:05:00");
    const end = at("12:20:00");

    it("returns the latest occurrence in (start, end]", () => {
        expect(getLatestOccurrenceInWindow("*/5 * * * *", start, end)).toEqual(at("12:20:00"));
    });

    it("excludes an occurrence exactly at the window start", () => {
        expect(getLatestOccurrenceInWindow("5 * * * *", start, end)).toBeNull();
    });

    it("returns null when nothing fires in the window", () => {
        expect(getLatestOccurrenceInWindow("0 * * * *", start, end)).toBeNull();
    });

    it("throws on an invalid pattern", () => {
        expect(() => getLatestOccurrenceInWindow("not a cron", start, end)).toThrow();
    });
});

/** In-memory claim store mimicking the Mongo atomic last-run claim. */
function makeClaimStore() {
    const lastRun = new Map<string, number>();
    const claim = vi.fn(async (key: string, occurrence: Date) => {
        const previous = lastRun.get(key);
        if (previous !== undefined && previous >= occurrence.getTime()) return false;
        lastRun.set(key, occurrence.getTime());
        return true;
    });
    return { claim, lastRun };
}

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

        const results = await driver.runDueRecurringJobs(at("12:15:20"), 5);

        expect(subscriptions).toHaveBeenCalledTimes(1);
        expect(subscriptions.mock.calls[0]![0]).toEqual(
            expect.objectContaining({ name: "cancel-expired", data: expect.objectContaining({ jobType: "cancel-expired" }) })
        );
        expect(aiPipeline).not.toHaveBeenCalled();
        expect(results).toEqual([
            { queueName: "subscriptions", jobName: "cancel-expired", status: "completed", occurrence: at("12:15:00").toISOString() },
        ]);
    });

    it("an early tick (12:04:59.9) still picks up the 12:05 occurrence", async () => {
        const { driver, subscriptions } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "job", data: {}, cronPattern: "5 * * * *" });

        const results = await driver.runDueRecurringJobs(at("12:04:59.900"), 5);

        expect(subscriptions).toHaveBeenCalledTimes(1);
        expect(results[0]!.occurrence).toBe(at("12:05:00").toISOString());
    });

    it("a late tick still picks up an occurrence just before the nominal window", async () => {
        const { driver, subscriptions } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "job", data: {}, cronPattern: "5 * * * *" });

        await driver.runDueRecurringJobs(at("12:10:40"), 5);

        expect(subscriptions).toHaveBeenCalledTimes(1);
    });

    it("runs only the latest occurrence once even when the window spans many", async () => {
        const { driver, subscriptions } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "every-15", data: {}, cronPattern: "*/15 * * * *" });

        const results = await driver.runDueRecurringJobs(at("04:00:00"), 1440);

        expect(subscriptions).toHaveBeenCalledTimes(1);
        expect(results[0]!.occurrence).toBe(at("04:00:00").toISOString());
    });

    it("with a claim fn, overlapping ticks run each occurrence at most once", async () => {
        const { driver, subscriptions } = setup();
        const { claim } = makeClaimStore();
        driver.setRecurringRunClaim(claim);
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "cancel-paypal", data: {}, cronPattern: "*/15 * * * *" });

        // 5-minute tick and the daily backstop fire at the same time, then another 5-minute tick
        await Promise.all([
            driver.runDueRecurringJobs(at("04:00:02"), 5),
            driver.runDueRecurringJobs(at("04:00:05"), 1440),
        ]);
        const later = await driver.runDueRecurringJobs(at("04:05:00"), 5);

        expect(subscriptions).toHaveBeenCalledTimes(1);
        expect(claim).toHaveBeenCalledWith("subscriptions:cancel-paypal", at("04:00:00"));
        expect(later).toEqual([]);
    });

    it("the daily backstop skips a daily job that a 5-minute tick already ran", async () => {
        const { driver, aiPipeline } = setup();
        const { claim } = makeClaimStore();
        driver.setRecurringRunClaim(claim);
        driver.addRecurringJob({ queueName: "ai_pipeline", jobName: "ai-email-cleanup", data: {}, cronPattern: "0 3 * * *" });

        await driver.runDueRecurringJobs(at("03:00:10"), 5);
        await driver.runDueRecurringJobs(at("04:00:00"), 1440);

        expect(aiPipeline).toHaveBeenCalledTimes(1);
    });

    it("reports a failed claim without running the job", async () => {
        const { driver, subscriptions } = setup();
        driver.setRecurringRunClaim(vi.fn().mockRejectedValue(new Error("mongo down")));
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "a", data: {}, cronPattern: "*/5 * * * *" });

        const results = await driver.runDueRecurringJobs(at("12:05:00"), 5);

        expect(subscriptions).not.toHaveBeenCalled();
        expect(results[0]).toEqual(expect.objectContaining({ status: "failed", error: "Claim failed: mongo down" }));
    });

    it("reports a failed job without stopping the others", async () => {
        const { driver, subscriptions, aiPipeline } = setup();
        subscriptions.mockRejectedValue(new Error("db down"));
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "a", data: {}, cronPattern: "*/5 * * * *" });
        driver.addRecurringJob({ queueName: "ai_pipeline", jobName: "b", data: {}, cronPattern: "*/5 * * * *" });

        const results = await driver.runDueRecurringJobs(at("12:05:00"), 5);

        expect(aiPipeline).toHaveBeenCalledTimes(1);
        expect(results).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ jobName: "a", status: "failed", error: "db down" }),
                expect.objectContaining({ jobName: "b", status: "completed" }),
            ])
        );
    });

    it("skips due jobs whose queue has no processor (without claiming)", async () => {
        const { driver } = setup();
        const { claim } = makeClaimStore();
        driver.setRecurringRunClaim(claim);
        driver.addRecurringJob({ queueName: "scheduled", jobName: "digest", data: {}, cronPattern: "*/5 * * * *" });

        const results = await driver.runDueRecurringJobs(at("12:05:00"), 5);

        expect(results).toEqual([expect.objectContaining({ jobName: "digest", status: "skipped", error: "No processor registered" })]);
        expect(claim).not.toHaveBeenCalled();
    });

    it("reports invalid cron patterns as failed", async () => {
        const { driver, subscriptions } = setup();
        driver.addRecurringJob({ queueName: "subscriptions", jobName: "bad", data: {}, cronPattern: "nope" });

        const results = await driver.runDueRecurringJobs(at("12:05:00"), 5);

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
