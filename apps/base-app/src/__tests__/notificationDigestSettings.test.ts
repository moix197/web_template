/** The two settings of the daily summary email: its switch and its schedule. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isValidCronPattern } from "@moix197/queue/server";
import { getJobSchedule, isJobEnabled, isNotificationDigestEnabled, scheduledJobs } from "@/config/scheduledJobs";
import { checkKnobs } from "@/config/env/rules/knobs";

const job = scheduledJobs.find(({ jobType }) => jobType === "notification-digest")!;

afterEach(() => vi.unstubAllEnvs());

describe("ENABLE_NOTIFICATION_DIGEST", () => {
    it.each([
        [undefined, true],
        ["true", true],
        ["false", false],
        ["", false],
    ])("%j → %j", (value, enabled) => {
        vi.stubEnv("ENABLE_NOTIFICATION_DIGEST", value);
        expect(isJobEnabled(job)).toBe(enabled);
        expect(isNotificationDigestEnabled()).toBe(enabled);
    });
});

describe("SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON", () => {
    it("defaults to a morning window with room for retries", () => {
        vi.stubEnv("SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON", undefined);
        expect(getJobSchedule(job)).toBe("*/15 9-11 * * *");
        expect(isValidCronPattern(getJobSchedule(job))).toBe(true);
    });

    it("replaces the schedule, and a value that is no schedule is reported at startup", () => {
        vi.stubEnv("SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON", "*/15 6-8 * * *");
        expect(getJobSchedule(job)).toBe("*/15 6-8 * * *");
        expect(checkKnobs({ SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON: "daily" })).toHaveLength(1);
        expect(checkKnobs({ SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON: "*/15 6-8 * * *" })).toHaveLength(0);
    });
});
