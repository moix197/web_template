import { describe, expect, it } from "vitest";
import { isValidCronPattern } from "../inlineDriver";

describe("isValidCronPattern", () => {
    it.each(["0 6 * * *", "0 6 L * *", "0 6 * * WED", "0 6 1,15 * MON-FRI"])("accepts %s", (pattern) => {
        expect(isValidCronPattern(pattern)).toBe(true);
    });

    // bullmq brings its own cron-parser, which refuses these: the job would pass startup and never run
    it.each(["0 6 LW * *", "0 6 lw * *", "0 6 15W * *", "0 6 1,LW * *"])("refuses %s, which one of the queue drivers cannot run", (pattern) => {
        expect(isValidCronPattern(pattern)).toBe(false);
    });

    it.each(["daily", "0 6 * *", "0 0 6 * * *"])("refuses %s, which is not five parts", (pattern) => {
        expect(isValidCronPattern(pattern)).toBe(false);
    });
});
