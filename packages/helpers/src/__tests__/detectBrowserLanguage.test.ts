import { describe, it, expect } from "vitest";
import { detectBrowserLanguage } from "../detectBrowserLocale";

describe("detectBrowserLanguage", () => {
    it("(a) strips region tag and returns first match: ['es-MX','en'] → 'es'", () => {
        expect(detectBrowserLanguage(["es-MX", "en"], ["en", "es"])).toBe("es");
    });

    it("(b) returns 'en' fallback when no supported match: ['fr','de'] → 'en'", () => {
        expect(detectBrowserLanguage(["fr", "de"], ["en", "es"])).toBe("en");
    });

    it("(c) returns 'en' fallback on empty input array: [] → 'en'", () => {
        expect(detectBrowserLanguage([], ["en", "es"])).toBe("en");
    });

    it("(d) matches bare language code without region tag: ['en-US'] → 'en'", () => {
        expect(detectBrowserLanguage(["en-US"], ["en", "es"])).toBe("en");
    });
});
