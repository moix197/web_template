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

    it("renders an unanchored midnight-UTC date as its UTC calendar day (tz west of UTC)", () => {
        // Pure-date field stored as exactly midnight UTC. For a tz west of UTC,
        // the tz-local wall clock is the previous evening (20:00 the day before),
        // but the calendar date must NOT shift and must show no time.
        const utc = makeUtc("2026-06-13T00:00:00.000Z");
        const result = formatInTenantTimezone(utc, "America/New_York", "en");
        expect(result).toContain("Jun 13");
        expect(result).toContain("2026");
        expect(result).not.toContain("Jun 12"); // no backward day shift
        expect(result).not.toMatch(/\d{1,2}:\d{2}/); // no HH:MM time
        expect(result.toUpperCase()).not.toContain("AM");
        expect(result.toUpperCase()).not.toContain("PM");
    });

    it("renders an unanchored midnight-UTC date as its UTC calendar day (tz east of UTC)", () => {
        // For a tz east of UTC the tz-local wall clock is later the same day,
        // but the rendered calendar date must still be the stored UTC day.
        const utc = makeUtc("2026-06-13T00:00:00.000Z");
        const result = formatInTenantTimezone(utc, "Asia/Tokyo", "en");
        expect(result).toContain("Jun 13");
        expect(result).toContain("2026");
        expect(result).not.toMatch(/\d{1,2}:\d{2}/); // no HH:MM time
        expect(result.toUpperCase()).not.toContain("AM");
        expect(result.toUpperCase()).not.toContain("PM");
    });

    it("renders the local time for an anchored datetime that is not midnight UTC", () => {
        // 2026-06-13T06:00:00Z in Buenos Aires (UTC-3) => 03:00 local. Proves the
        // datetime path is unchanged by the UTC-midnight short-circuit.
        const utc = makeUtc("2026-06-13T06:00:00.000Z");
        const result = formatInTenantTimezone(
            utc,
            "America/Argentina/Buenos_Aires",
            "en"
        );
        expect(result).toContain("Jun 13");
        expect(result).toMatch(/\b0?3:00/);
        expect(result.toUpperCase()).toContain("AM");
    });

    it("renders date-only for an anchored date-only entry stored at tenant-tz midnight", () => {
        // 2026-06-13T04:00:00Z is 00:00 EDT — an anchored date-only entry (a
        // non-midnight-UTC instant that IS midnight in the target tz). Proves the
        // existing tz-local date-only path still works.
        const utc = makeUtc("2026-06-13T04:00:00.000Z");
        const result = formatInTenantTimezone(utc, "America/New_York", "en");
        expect(result).toContain("Jun 13");
        expect(result).toContain("2026");
        expect(result).not.toMatch(/\d{1,2}:\d{2}/); // no HH:MM time
        expect(result.toUpperCase()).not.toContain("AM");
        expect(result.toUpperCase()).not.toContain("PM");
    });
});
