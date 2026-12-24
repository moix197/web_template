import { beforeEach, describe, expect, it, vi } from "vitest";

// The dictionary and the language list are shared state: each test gets a fresh copy.
let i18n: typeof import("../index");
let server: typeof import("../server/index");

beforeEach(async () => {
    vi.resetModules();
    i18n = await import("../index");
    server = await import("../server/index");
});

const textIn = (leaf: object, code: string) => (leaf as Record<string, string>)[code];
const french = { fr: { name: "Français", texts: { "common.save": "Enregistrer", "billingAdmin.title": "Facturation" } } };

describe("registerLanguages", () => {
    it("changes nothing when there is nothing to add", () => {
        const before = JSON.stringify(i18n.uiStrings);
        i18n.registerLanguages({});
        expect(JSON.stringify(i18n.uiStrings)).toBe(before);
        expect(i18n.SUPPORTED_LOCALES).toEqual(["en", "es"]);
    });

    it("adds a language, in English where a text is missing", () => {
        i18n.registerLanguages(french);
        expect(i18n.SUPPORTED_LOCALES).toEqual(["en", "es", "fr"]);
        expect(textIn(i18n.uiStrings.common.save, "fr")).toBe("Enregistrer");
        expect(textIn(i18n.uiStrings.save, "fr")).toBe("Enregistrer");
        expect(textIn(i18n.uiStrings.common.cancel, "fr")).toBe("Cancel");
        expect(server.serverT("common.save", undefined, "fr")).toBe("Enregistrer");
        expect(server.parseAcceptLanguage("fr-CA,en;q=0.8")).toBe("fr");
        expect(i18n.resolveLocaleFromPreference("fr")).toBe("fr");
        expect(server.resolveTenantLanguage({ language: "fr" })).toBe("fr");
    });

    it("replaces a core text, also where an added language starts from it", () => {
        i18n.registerLanguages({ ...french, en: { texts: { "common.cancel": "Never mind" } } });
        expect(i18n.uiStrings.common.cancel).toEqual({ en: "Never mind", es: "Cancelar", fr: "Never mind" });
    });

    it("can run twice", () => {
        i18n.registerLanguages(french);
        const once = JSON.stringify(i18n.uiStrings);
        i18n.registerLanguages(french);
        expect(JSON.stringify(i18n.uiStrings)).toBe(once);
        expect(i18n.SUPPORTED_LOCALES).toEqual(["en", "es", "fr"]);
    });

    it("refuses a text that does not exist, a missing name and a bad code", () => {
        expect(() => i18n.registerLanguages({ es: { texts: { "common.nope": "x" } } })).toThrow("texts that do not exist: common.nope");
        expect(() => i18n.registerLanguages({ es: { texts: { common: "x" } } })).toThrow("texts that do not exist: common");
        expect(() => i18n.registerLanguages({ fr: { texts: {} } })).toThrow('"fr" needs a name');
        expect(() => i18n.registerLanguages({ "fr-CA": { name: "x", texts: {} } })).toThrow("not: fr-CA");
    });
});
