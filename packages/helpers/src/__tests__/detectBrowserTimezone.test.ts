import { describe, it, expect, afterEach, vi } from "vitest";
import { TENANT_TIMEZONES } from "../timezones";
import { detectBrowserTimezone } from "../detectBrowserLocale";

function stubIntlTimezone(timeZone: string) {
    vi.stubGlobal("Intl", {
        DateTimeFormat: () => ({
            resolvedOptions: () => ({ timeZone }),
        }),
    });
}

describe("detectBrowserTimezone", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('returns "UTC" when Intl is unavailable (SSR / legacy runtime)', () => {
        vi.stubGlobal("Intl", undefined);
        expect(detectBrowserTimezone([...TENANT_TIMEZONES])).toBe("UTC");
    });

    it('returns "UTC" when Intl.DateTimeFormat is not a function', () => {
        vi.stubGlobal("Intl", {});
        expect(detectBrowserTimezone([...TENANT_TIMEZONES])).toBe("UTC");
    });

    it('returns "UTC" when resolvedOptions throws', () => {
        vi.stubGlobal("Intl", {
            DateTimeFormat: () => ({
                resolvedOptions: () => {
                    throw new Error("boom");
                },
            }),
        });
        expect(detectBrowserTimezone([...TENANT_TIMEZONES])).toBe("UTC");
    });

    it("returns the detected zone when it is in the supported list", () => {
        stubIntlTimezone("America/New_York");
        expect(detectBrowserTimezone([...TENANT_TIMEZONES])).toBe("America/New_York");
    });

    it('returns "UTC" when the detected zone is not in the supported list', () => {
        stubIntlTimezone("Pacific/Auckland");
        expect(detectBrowserTimezone(["UTC", "America/New_York"])).toBe("UTC");
    });

    it('returns "UTC" when the detected zone is empty/undefined', () => {
        stubIntlTimezone("");
        expect(detectBrowserTimezone([...TENANT_TIMEZONES])).toBe("UTC");
    });
});
