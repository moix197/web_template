import { describe, it, expect } from "vitest";
import { isValidIanaTimezone, TENANT_TIMEZONES } from "../timezones";

describe("isValidIanaTimezone", () => {
    it('returns true for "UTC" (B1 regression — supportedValuesOf omits it)', () => {
        expect(isValidIanaTimezone("UTC")).toBe(true);
    });

    it('returns true for "Etc/GMT+5" (alias zone outside supportedValuesOf)', () => {
        expect(isValidIanaTimezone("Etc/GMT+5")).toBe(true);
    });

    it('returns true for "America/Argentina/Buenos_Aires"', () => {
        expect(isValidIanaTimezone("America/Argentina/Buenos_Aires")).toBe(true);
    });

    it('returns true for a canonical location zone like "America/New_York"', () => {
        expect(isValidIanaTimezone("America/New_York")).toBe(true);
    });

    it('returns false for an unknown zone like "Fake/Zone"', () => {
        expect(isValidIanaTimezone("Fake/Zone")).toBe(false);
    });

    it("returns false for an empty string", () => {
        expect(isValidIanaTimezone("")).toBe(false);
    });

    it("returns false for non-string input", () => {
        expect(isValidIanaTimezone(null as unknown as string)).toBe(false);
        expect(isValidIanaTimezone(undefined as unknown as string)).toBe(false);
        expect(isValidIanaTimezone(123 as unknown as string)).toBe(false);
    });

    it("memoization does not change results (repeat calls identical)", () => {
        const inputs = ["UTC", "Fake/Zone", "Etc/GMT+5", ""];
        const first = inputs.map((tz) => isValidIanaTimezone(tz));
        const second = inputs.map((tz) => isValidIanaTimezone(tz));
        const third = inputs.map((tz) => isValidIanaTimezone(tz));
        expect(second).toEqual(first);
        expect(third).toEqual(first);
    });
});

describe("TENANT_TIMEZONES", () => {
    it("every curated tenant timezone is a valid IANA zone", () => {
        for (const tz of TENANT_TIMEZONES) {
            expect(isValidIanaTimezone(tz), `${tz} should be valid`).toBe(true);
        }
    });

    it('includes "UTC" and "America/Argentina/Buenos_Aires" (M3 user decision)', () => {
        expect(TENANT_TIMEZONES).toContain("UTC");
        expect(TENANT_TIMEZONES).toContain("America/Argentina/Buenos_Aires");
    });
});
