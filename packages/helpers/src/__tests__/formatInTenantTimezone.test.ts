import { describe, it, expect } from "vitest";
import { formatInTenantTimezone } from "../dateHelpers";

/** Builds a UTC Date from an ISO string for fixture clarity. */
function makeUtc(iso: string): Date {
    return new Date(iso);
}

describe("formatInTenantTimezone", () => {
    it("renders date-only when the time-of-day in tz is midnight", () => {
        // 2024-06-15T03:00:00Z is 2024-06-14 23:00? No — EDT is UTC-4, so
        // 03:00Z => 2024-06-14 23:00 ET. To hit tz-midnight we need 04:00Z.
        // Use a UTC instant that lands on local midnight: 2024-06-15T04:00:00Z
        // => 2024-06-15 00:00 EDT.
        const utc = makeUtc("2024-06-15T04:00:00.000Z");
        const result = formatInTenantTimezone(utc, "America/New_York", "en");
        // Date-only: no time component, shows the calendar date.
        expect(result).toContain("Jun");
        expect(result).toContain("15");
        expect(result).toContain("2024");
        expect(result).not.toMatch(/\d{1,2}:\d{2}/); // no HH:MM time
        expect(result.toUpperCase()).not.toContain("AM");
        expect(result.toUpperCase()).not.toContain("PM");
    });

    it("renders datetime with the time when not midnight in tz", () => {
        // 2024-06-15T07:00:00Z in America/New_York (EDT, UTC-4) => 03:00 local.
        const utc = makeUtc("2024-06-15T07:00:00.000Z");
        const result = formatInTenantTimezone(utc, "America/New_York", "en");
        expect(result).toContain("Jun");
        expect(result).toContain("15");
        expect(result).toContain("2024");
        expect(result).toMatch(/\d{1,2}:00/); // shows the minutes
        expect(result.toUpperCase()).toContain("AM");
        // 03:00 EDT — hour digit present (allow "3" or "03").
        expect(result).toMatch(/\b0?3:00/);
    });

    it("renders the post-gap spring-forward hour correctly", () => {
        // 2024-03-10T07:30:00Z in America/New_York is 03:30 EDT (post-gap).
        const utc = makeUtc("2024-03-10T07:30:00.000Z");
        const result = formatInTenantTimezone(utc, "America/New_York", "en");
        expect(result).toMatch(/\b0?3:30/);
        expect(result.toUpperCase()).toContain("AM");
        expect(result).toContain("Mar");
        expect(result).toContain("10");
    });

    it("falls back to toLocaleDateString for an invalid timezone", () => {
        const utc = makeUtc("2024-06-15T07:00:00.000Z");
        const result = formatInTenantTimezone(utc, "NotATimezone", "en");
        expect(result).toBe(utc.toLocaleDateString());
    });
});
