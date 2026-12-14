import { describe, it, expect } from "vitest";
import { getLatestOccurrenceInWindow } from "../inlineDriver";

// Cron patterns are evaluated in the process-local time zone (UTC on Vercel).
// Dates are built with local constructors so the cases hold under any TZ.
const d = (y: number, mo: number, day: number, h: number, mi: number) =>
    new Date(y, mo - 1, day, h, mi);

describe("getLatestOccurrenceInWindow (process-local cron evaluation)", () => {
    it.each([
        ["*/15 * * * *", d(2026, 1, 1, 10, 7), d(2026, 1, 1, 10, 15)],
        ["0 * * * *", d(2026, 1, 1, 10, 30), d(2026, 1, 1, 11, 0)],
        ["0 9 * * 1", d(2026, 1, 4, 12, 0), d(2026, 1, 5, 9, 0)],
    ])("%s fires at the next local occurrence", (pattern, start, next) => {
        expect(getLatestOccurrenceInWindow(pattern, start, next)?.getTime()).toBe(next.getTime());
        expect(getLatestOccurrenceInWindow(pattern, start, new Date(next.getTime() - 1))).toBeNull();
    });

    it("returns only the latest occurrence when several fired in the window", () => {
        const result = getLatestOccurrenceInWindow(
            "*/15 * * * *",
            d(2026, 1, 1, 10, 0),
            d(2026, 1, 1, 10, 50)
        );
        expect(result?.getTime()).toBe(d(2026, 1, 1, 10, 45).getTime());
    });

    it("excludes an occurrence exactly at the window start", () => {
        expect(
            getLatestOccurrenceInWindow("0 * * * *", d(2026, 1, 1, 10, 0), d(2026, 1, 1, 10, 30))
        ).toBeNull();
    });

    it("throws on an invalid cron pattern", () => {
        expect(() => getLatestOccurrenceInWindow("not a cron", new Date(0), new Date(1000))).toThrow();
    });
});
