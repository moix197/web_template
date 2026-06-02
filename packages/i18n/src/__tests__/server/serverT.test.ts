import { describe, it, expect } from "vitest";
import { serverT } from "../../server/serverT";
import { runWithLocale } from "../../server/als";
import { uiStrings } from "../../uiStrings";

describe("serverT — ALS-driven mode", () => {
    it("returns ES string when ALS locale is 'es'", () => {
        let result: string | undefined;
        runWithLocale("es", () => {
            result = serverT("errors.itemIdRequired");
        });
        expect(result).toBe(uiStrings.errors.itemIdRequired.es);
    });

    it("returns EN string when ALS locale is 'en'", () => {
        let result: string | undefined;
        runWithLocale("en", () => {
            result = serverT("errors.itemIdRequired");
        });
        expect(result).toBe(uiStrings.errors.itemIdRequired.en);
    });

    it("falls back to EN for an unknown ALS locale", () => {
        let result: string | undefined;
        runWithLocale("fr", () => {
            result = serverT("errors.itemIdRequired");
        });
        // 'fr' not in uiStrings — falls back to EN leaf
        expect(result).toBe(uiStrings.errors.itemIdRequired.en);
    });

    it("returns the key itself for an unknown key (graceful degradation)", () => {
        let result: string | undefined;
        runWithLocale("es", () => {
            result = serverT("errors.doesNotExist");
        });
        expect(result).toBe("errors.doesNotExist");
    });

    it("interpolates args into the translated string", () => {
        // Use a key with {{token}} placeholder — noXYet is a good candidate
        let result: string | undefined;
        runWithLocale("es", () => {
            result = serverT("common.noXYet", { label: "items" });
        });
        expect(result).toBe("Sin items aún");
    });
});

describe("serverT — localeOverride mode (bypasses ALS)", () => {
    it("returns ES string when localeOverride='es', regardless of ALS context", () => {
        // Called OUTSIDE any runWithLocale — ALS would give 'en'
        const result = serverT("errors.itemIdRequired", {}, "es");
        expect(result).toBe(uiStrings.errors.itemIdRequired.es);
    });

    it("returns EN string when localeOverride='en'", () => {
        const result = serverT("errors.itemIdRequired", {}, "en");
        expect(result).toBe(uiStrings.errors.itemIdRequired.en);
    });

    it("returns EN fallback when localeOverride=undefined outside any ALS context", () => {
        // No runWithLocale and no override → defaults to 'en' via getRequestLocale()
        const result = serverT("errors.itemIdRequired", {}, undefined);
        expect(result).toBe(uiStrings.errors.itemIdRequired.en);
    });

    it("localeOverride takes precedence over the ALS context", () => {
        let result: string | undefined;
        runWithLocale("es", () => {
            // Even though ALS says 'es', override forces 'en'
            result = serverT("errors.itemIdRequired", {}, "en");
        });
        expect(result).toBe(uiStrings.errors.itemIdRequired.en);
    });
});
