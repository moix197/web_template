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

    it("(e) is case-insensitive (M4): ['ES'] → 'es'", () => {
        expect(detectBrowserLanguage(["ES"], ["en", "es"])).toBe("es");
    });

    it("(f) is case-insensitive with region tag: ['ES-AR'] → 'es'", () => {
        expect(detectBrowserLanguage(["ES-AR"], ["en", "es"])).toBe("es");
    });

    it("(g) is null-safe: null languages → 'en'", () => {
        expect(detectBrowserLanguage(null, ["en", "es"])).toBe("en");
    });

    it("(h) is null-safe: undefined languages → 'en'", () => {
        expect(detectBrowserLanguage(undefined, ["en", "es"])).toBe("en");
    });

    it("(i) skips empty entries: [''] → 'en'", () => {
        expect(detectBrowserLanguage([""], ["en", "es"])).toBe("en");
    });

    it("(j) handles malformed tags: ['-'] → 'en'; ['-', 'es-'] → 'es'", () => {
        expect(detectBrowserLanguage(["-"], ["en", "es"])).toBe("en");
        expect(detectBrowserLanguage(["-", "es-"], ["en", "es"])).toBe("es");
    });

    it("(k) returns 'en' fallback when supported list is empty", () => {
        expect(detectBrowserLanguage(["es", "en"], [])).toBe("en");
    });

    it("(l) preserves preference order: ['en-GB','es'] → 'en'; ['es','en'] → 'es'", () => {
        expect(detectBrowserLanguage(["en-GB", "es"], ["en", "es"])).toBe("en");
        expect(detectBrowserLanguage(["es", "en"], ["en", "es"])).toBe("es");
    });
});
