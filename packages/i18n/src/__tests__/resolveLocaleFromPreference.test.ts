import { describe, it, expect } from "vitest";
import { resolveLocaleFromPreference } from "../resolveLocaleFromPreference";

describe("resolveLocaleFromPreference", () => {
    it('returns "en" for empty string (DEFAULT_PREFERENCES.locale sentinel)', () => {
        expect(resolveLocaleFromPreference("")).toBe("en");
    });

    it('returns "en" for null', () => {
        expect(resolveLocaleFromPreference(null)).toBe("en");
    });

    it('returns "en" for undefined', () => {
        expect(resolveLocaleFromPreference(undefined)).toBe("en");
    });

    it('returns "en" for the "en" locale code', () => {
        expect(resolveLocaleFromPreference("en")).toBe("en");
    });

    it('returns "es" for the "es" locale code', () => {
        expect(resolveLocaleFromPreference("es")).toBe("es");
    });

    it('returns "en" for an unknown/garbage string', () => {
        expect(resolveLocaleFromPreference("fr")).toBe("en");
    });

    it('returns "en" for a random garbage string', () => {
        expect(resolveLocaleFromPreference("xyzzy-not-a-locale")).toBe("en");
    });
});
