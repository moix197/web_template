import { describe, it, expect } from "vitest";
import { resolveInitialLocale } from "../../server/resolveInitialLocale";

describe("resolveInitialLocale", () => {
    it("null → 'en' (absent header / bot-crawler with no Accept-Language)", () => {
        expect(resolveInitialLocale(null)).toBe("en");
    });

    it("undefined → 'en'", () => {
        expect(resolveInitialLocale(undefined)).toBe("en");
    });

    it("empty string → 'en'", () => {
        expect(resolveInitialLocale("")).toBe("en");
    });

    it("malformed value → 'en'", () => {
        expect(resolveInitialLocale("not-a-locale;q=bad")).toBe("en");
    });

    it("'es-MX,es;q=0.9,en;q=0.8' → 'es' (region stripped, highest q match)", () => {
        expect(resolveInitialLocale("es-MX,es;q=0.9,en;q=0.8")).toBe("es");
    });

    it("'en-US' → 'en'", () => {
        expect(resolveInitialLocale("en-US")).toBe("en");
    });

    it("unsupported 'fr' → 'en'", () => {
        expect(resolveInitialLocale("fr")).toBe("en");
    });

    it("region-tagged unsupported 'zh-CN' → 'en' (region stripped, then rejected)", () => {
        expect(resolveInitialLocale("zh-CN")).toBe("en");
    });

    it("region-tagged unsupported with weights 'de-DE,fr;q=0.8' → 'en'", () => {
        expect(resolveInitialLocale("de-DE,fr;q=0.8")).toBe("en");
    });

    it("delegates weighted q-value ordering to parseAcceptLanguage", () => {
        // en has higher q than es → 'en'
        expect(resolveInitialLocale("fr;q=1.0,en;q=0.9,es;q=0.5")).toBe("en");
    });
});
