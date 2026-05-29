import { describe, it, expect } from "vitest";
import { parseAcceptLanguage } from "../../server/parseAcceptLanguage";

describe("parseAcceptLanguage", () => {
    it("parses 'es-MX,es;q=0.9,en;q=0.8' → 'es'", () => {
        expect(parseAcceptLanguage("es-MX,es;q=0.9,en;q=0.8")).toBe("es");
    });

    it("parses 'fr,de' → 'en' (unsupported languages fall back to en)", () => {
        expect(parseAcceptLanguage("fr,de")).toBe("en");
    });

    it("parses empty string → 'en'", () => {
        expect(parseAcceptLanguage("")).toBe("en");
    });

    it("parses 'en-US' → 'en'", () => {
        expect(parseAcceptLanguage("en-US")).toBe("en");
    });

    it("parses 'es' → 'es'", () => {
        expect(parseAcceptLanguage("es")).toBe("es");
    });

    it("parses 'en' → 'en'", () => {
        expect(parseAcceptLanguage("en")).toBe("en");
    });

    it("respects q-value ordering — picks highest q match", () => {
        // es has q=0.5, en has q=0.9 → should return 'en'
        expect(parseAcceptLanguage("fr;q=1.0,en;q=0.9,es;q=0.5")).toBe("en");
    });

    it("parses 'ES' (uppercase) → 'es' (case-insensitive)", () => {
        expect(parseAcceptLanguage("ES")).toBe("es");
    });
});
