import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { getLatestOccurrenceInWindow } from "../inlineDriver";

// Cron patterns are evaluated in UTC, the same as the BullMQ job schedulers,
// whatever the process time zone is.
const utc = (y: number, mo: number, day: number, h: number, mi: number) =>
    new Date(Date.UTC(y, mo - 1, day, h, mi));

describe("getLatestOccurrenceInWindow (UTC cron evaluation)", () => {
    it.each([
        ["*/15 * * * *", utc(2026, 1, 1, 10, 7), utc(2026, 1, 1, 10, 15)],
        ["0 * * * *", utc(2026, 1, 1, 10, 30), utc(2026, 1, 1, 11, 0)],
        ["0 9 * * 1", utc(2026, 1, 4, 12, 0), utc(2026, 1, 5, 9, 0)],
    ])("%s fires at the next UTC occurrence", (pattern, start, next) => {
        expect(getLatestOccurrenceInWindow(pattern, start, next)?.getTime()).toBe(next.getTime());
        expect(getLatestOccurrenceInWindow(pattern, start, new Date(next.getTime() - 1))).toBeNull();
    });

    it("returns only the latest occurrence when several fired in the window", () => {
        const result = getLatestOccurrenceInWindow(
            "*/15 * * * *",
            utc(2026, 1, 1, 10, 0),
            utc(2026, 1, 1, 10, 50)
        );
        expect(result?.getTime()).toBe(utc(2026, 1, 1, 10, 45).getTime());
    });

    it("excludes an occurrence exactly at the window start", () => {
        expect(
            getLatestOccurrenceInWindow("0 * * * *", utc(2026, 1, 1, 10, 0), utc(2026, 1, 1, 10, 30))
        ).toBeNull();
    });

    it("throws on an invalid cron pattern", () => {
        expect(() => getLatestOccurrenceInWindow("not a cron", new Date(0), new Date(1000))).toThrow();
    });
});

describe("getLatestOccurrenceInWindow under TZ=America/Caracas", () => {
    const originalTz = process.env.TZ;

    beforeAll(() => {
        process.env.TZ = "America/Caracas";
    });

    afterAll(() => {
        if (originalTz === undefined) delete process.env.TZ;
        else process.env.TZ = originalTz;
    });

    it("runs with a non-UTC process time zone", () => {
        expect(new Date(Date.UTC(2026, 0, 5, 9, 0)).getHours()).toBe(5);
    });

    it("computes the next occurrence in UTC, not local time", () => {
        const next = getLatestOccurrenceInWindow("0 9 * * 1", utc(2026, 1, 4, 12, 0), utc(2026, 1, 5, 9, 0));
        expect(next?.toISOString()).toBe("2026-01-05T09:00:00.000Z");
    });
});
