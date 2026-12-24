/** The job that looks for unfinished payments: its switch, its schedule and its place in the queue. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueueManager } from "@moix197/queue/server";
import { SUBSCRIPTION_QUEUE, initializeSubscriptionWorkers } from "@moix197/payments/server";
import { getJobSchedule, isJobEnabled, isUnfinishedPaymentsCheckEnabled, scheduledJobs } from "@/config/scheduledJobs";
import { checkKnobs } from "@/config/env/rules/knobs";

const db = vi.hoisted(() => ({ getDataFromDb: vi.fn(async () => []) }));
vi.mock("@moix197/db/server", async (original) => ({ ...(await original<typeof import("@moix197/db/server")>()), ...db }));

const job = scheduledJobs.find(({ jobType }) => jobType === "check-unfinished-payments")!;

beforeEach(() => {
    db.getDataFromDb.mockClear();
    vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

it("runs every 15 minutes on the subscription queue; the schedule can be changed", () => {
    expect(job.queueName).toBe(SUBSCRIPTION_QUEUE);
    expect(getJobSchedule(job)).toBe("*/15 * * * *");
    vi.stubEnv("SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON", "0 * * * *");
    expect(getJobSchedule(job)).toBe("0 * * * *");
    expect(checkKnobs({ SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON: "hourly" })).toHaveLength(1);
});

describe("ENABLE_UNFINISHED_PAYMENTS_CHECK", () => {
    it.each([[undefined, true], ["true", true], ["false", false]])("%j → %j, also for a schedule Redis still holds", async (value, enabled) => {
        vi.stubEnv("ENABLE_UNFINISHED_PAYMENTS_CHECK", value);
        expect(isJobEnabled(job)).toBe(enabled);

        const register = vi.spyOn(QueueManager, "registerWorker").mockImplementation(() => undefined as never);
        vi.spyOn(QueueManager, "addRecurringJob").mockResolvedValue(undefined);
        await initializeSubscriptionWorkers({ models: {}, systemTenantId: "64b000000000000000000009", isUnfinishedPaymentsCheckEnabled });
        const processor = register.mock.calls[0]![1] as (job: unknown) => Promise<unknown>;
        await processor({ id: "1", data: { jobType: job.jobType, tenantId: "64b000000000000000000009" } });
        expect(db.getDataFromDb).toHaveBeenCalledTimes(enabled ? 2 : 0);
    });
});
