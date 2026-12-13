import { describe, it, expect } from "vitest";
import { getLatestOccurrenceInWindow } from "../inlineDriver";

const iso = (d: Date | null) => (d ? d.toISOString().replace(".000Z", "Z") : null);

describe("getLatestOccurrenceInWindow (UTC cron evaluation)", () => {
    it.each([
        ["*/15 * * * *", "2026-01-01T10:07:00Z", "2026-01-01T10:15:00Z"],
        ["0 * * * *", "2026-01-01T10:30:00Z", "2026-01-01T11:00:00Z"],
        ["0 9 * * 1", "2026-01-04T12:00:00Z", "2026-01-05T09:00:00Z"],
    ])("%s after %s fires at %s", (pattern, after, expectedNext) => {
        const start = new Date(after);
        const next = new Date(expectedNext);
        expect(iso(getLatestOccurrenceInWindow(pattern, start, next))).toBe(expectedNext);
        expect(getLatestOccurrenceInWindow(pattern, start, new Date(next.getTime() - 1))).toBeNull();
    });

    it("returns only the latest occurrence when several fired in the window", () => {
        const result = getLatestOccurrenceInWindow(
            "*/15 * * * *",
            new Date("2026-01-01T10:00:00Z"),
            new Date("2026-01-01T10:50:00Z")
        );
        expect(iso(result)).toBe("2026-01-01T10:45:00Z");
    });

    it("excludes an occurrence exactly at the window start", () => {
        const result = getLatestOccurrenceInWindow(
            "0 * * * *",
            new Date("2026-01-01T10:00:00Z"),
            new Date("2026-01-01T10:30:00Z")
        );
        expect(result).toBeNull();
    });

    it("throws on an invalid cron pattern", () => {
        expect(() =>
            getLatestOccurrenceInWindow("not a cron", new Date(0), new Date(1000))
        ).toThrow();
    });
});
