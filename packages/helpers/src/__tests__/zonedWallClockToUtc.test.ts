import { describe, it, expect } from "vitest";
import { zonedWallClockToUtc } from "../dateHelpers";

/**
 * Builds a "naively local" wall-clock Date whose UTC fields hold the intended
 * wall-clock time in the tenant timezone (mirrors how a browser InputDate emits
 * an ISO string built from the user's typed local time).
 */
function makeWallClock(
    overrides: {
        year?: number;
        month?: number; // 1-based
        day?: number;
        hour?: number;
        minute?: number;
    } = {}
): Date {
    const {
        year = 2024,
        month = 6,
        day = 15,
        hour = 3,
        minute = 0,
    } = overrides;
    return new Date(Date.UTC(year, month - 1, day, hour, minute));
}

describe("zonedWallClockToUtc", () => {
    it("converts standard summer wall-clock (EDT, UTC-4) to UTC", () => {
        // 2024-06-15 03:00 wall-clock in America/New_York (EDT) => 07:00 UTC
        const wall = makeWallClock({ hour: 3, minute: 0 });
        const result = zonedWallClockToUtc(wall, "America/New_York");
        expect(result.toISOString()).toBe("2024-06-15T07:00:00.000Z");
    });

    it("resolves a spring-forward skipped wall time to the post-gap instant", () => {
        // 2024-03-10 02:30 does not exist in America/New_York (clocks skip
        // 02:00 -> 03:00). Must resolve to 03:30 EST = 07:30 UTC.
        const wall = makeWallClock({ month: 3, day: 10, hour: 2, minute: 30 });
        const result = zonedWallClockToUtc(wall, "America/New_York");
        expect(result.toISOString()).toBe("2024-03-10T07:30:00.000Z");
    });

    it("handles the instant just before spring-forward (01:59 EST)", () => {
        // 2024-03-10 01:59 in America/New_York is still EST (UTC-5) => 06:59 UTC
        const wall = makeWallClock({ month: 3, day: 10, hour: 1, minute: 59 });
        const result = zonedWallClockToUtc(wall, "America/New_York");
        expect(result.toISOString()).toBe("2024-03-10T06:59:00.000Z");
    });

    it("handles the instant just after spring-forward (03:01 EDT)", () => {
        // 2024-03-10 03:01 in America/New_York is EDT (UTC-4) => 07:01 UTC
        const wall = makeWallClock({ month: 3, day: 10, hour: 3, minute: 1 });
        const result = zonedWallClockToUtc(wall, "America/New_York");
        expect(result.toISOString()).toBe("2024-03-10T07:01:00.000Z");
    });

    it("resolves an ambiguous fall-back wall time to the FIRST occurrence", () => {
        // 2024-11-03 01:30 occurs twice in America/New_York. Must resolve to the
        // first occurrence (pre-transition, EDT/UTC-4) => 05:30 UTC, NOT 06:30.
        const wall = makeWallClock({ month: 11, day: 3, hour: 1, minute: 30 });
        const result = zonedWallClockToUtc(wall, "America/New_York");
        expect(result.toISOString()).toBe("2024-11-03T05:30:00.000Z");
    });

    it("never produces the SECOND fall-back occurrence (06:30 UTC)", () => {
        // Documents that callers cannot select the second (EST) occurrence.
        const wall = makeWallClock({ month: 11, day: 3, hour: 1, minute: 30 });
        const result = zonedWallClockToUtc(wall, "America/New_York");
        expect(result.toISOString()).not.toBe("2024-11-03T06:30:00.000Z");
    });

    it("converts a Buenos Aires (UTC-3) wall time correctly", () => {
        // 2024-06-15 03:00 wall-clock in America/Argentina/Buenos_Aires (UTC-3)
        // => 06:00 UTC (the canonical acid-test scenario).
        const wall = makeWallClock({ hour: 3, minute: 0 });
        const result = zonedWallClockToUtc(
            wall,
            "America/Argentina/Buenos_Aires"
        );
        expect(result.toISOString()).toBe("2024-06-15T06:00:00.000Z");
    });

    it("returns the wallClock unchanged for tz 'UTC'", () => {
        const wall = makeWallClock({ hour: 3, minute: 0 });
        const result = zonedWallClockToUtc(wall, "UTC");
        expect(result).toBe(wall);
        expect(result.toISOString()).toBe("2024-06-15T03:00:00.000Z");
    });

    it("returns the wallClock unchanged for an invalid timezone", () => {
        const wall = makeWallClock({ hour: 3, minute: 0 });
        const result = zonedWallClockToUtc(wall, "NotATimezone");
        expect(result).toBe(wall);
        expect(result.toISOString()).toBe("2024-06-15T03:00:00.000Z");
    });
});
