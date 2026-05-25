import { describe, it, expect, vi, afterEach } from "vitest";
import { detectBrowserLocale } from "../detectBrowserLocale";

describe("detectBrowserLocale", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("returns the primary language subtag from navigator.language", () => {
        vi.spyOn(globalThis, "navigator", "get").mockReturnValue({
            language: "en-US",
        } as Navigator);

        expect(detectBrowserLocale()).toBe("en");
    });

    it("returns just the language code when navigator.language has no region", () => {
        vi.spyOn(globalThis, "navigator", "get").mockReturnValue({
            language: "es",
        } as Navigator);

        expect(detectBrowserLocale()).toBe("es");
    });

    it("falls back to 'en' when navigator.language is an empty string", () => {
        vi.spyOn(globalThis, "navigator", "get").mockReturnValue({
            language: "",
        } as Navigator);

        expect(detectBrowserLocale()).toBe("en");
    });

    it("falls back to 'en' when navigator is undefined", () => {
        vi.spyOn(globalThis, "navigator", "get").mockReturnValue(
            undefined as unknown as Navigator,
        );

        expect(detectBrowserLocale()).toBe("en");
    });
});
