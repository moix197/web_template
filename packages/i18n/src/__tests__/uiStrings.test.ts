import { describe, it, expect } from "vitest";
import { uiStrings } from "../uiStrings";

/**
 * These are the namespace keys that sit at the top level of uiStrings.
 * They are objects containing locale values, not locale values themselves.
 * The completeness guard below skips them; they are tested in
 * uiStrings-namespaces.test.ts.
 */
const NAMESPACE_KEYS = new Set([
    "common",
    "forms",
    "confirmDialog",
    "creation",
    "nav",
    "notifications",
    "status",
    "auth",
    "preferences",
    "pwa",
    "import",
    "queue",
    "workspace",
    "quickMenu",
    "files",
    "filters",
    "comments",
    "errors",
    "success",
]);

/**
 * Completeness guard: every FLAT (non-namespace) key in uiStrings must have
 * both an "en" and an "es" value, and neither may be an empty string.
 *
 * This prevents accidental key deletion and ensures the flat-alias dictionary
 * is always bilingual before any component imports it.
 */
describe("uiStrings flat-alias completeness", () => {
    const flatKeys = Object.keys(uiStrings).filter(
        (k) => !NAMESPACE_KEYS.has(k),
    );

    it("exports at least one flat key", () => {
        expect(flatKeys.length).toBeGreaterThan(0);
    });

    for (const key of flatKeys) {
        describe(`flat key: "${key}"`, () => {
            it("has an English value", () => {
                const entry = (uiStrings as unknown as Record<string, Record<string, string>>)[key];
                expect(typeof entry.en).toBe("string");
                expect(entry.en.length).toBeGreaterThan(0);
            });

            it("has a Spanish value", () => {
                const entry = (uiStrings as unknown as Record<string, Record<string, string>>)[key];
                expect(typeof entry.es).toBe("string");
                expect(entry.es.length).toBeGreaterThan(0);
            });
        });
    }
});

/**
 * Spot-check specific flat keys that are used in modified components.
 * These tests fail explicitly if a key is accidentally renamed or removed.
 */
describe("uiStrings required flat keys", () => {
    const requiredKeys = [
        "create",
        "save",
        "cancel",
        "delete",
        "confirm",
        "edit",
        "view",
        "back",
        "next",
        "remove",
        "selectAnOption",
        "searchOptions",
        "noOptionsFound",
        "filterBy",
        "createNew",
        "bulkCreate",
        "singleItem",
        "loading",
        "noResults",
        "noResultsFor",
        "noRelatedItemsFound",
        "areYouSure",
        "areYouSureDelete",
        "yesImSure",
        "noCancel",
        "moreActions",
        "moveUp",
        "moveDown",
    ];

    for (const key of requiredKeys) {
        it(`contains flat key "${key}"`, () => {
            expect(uiStrings).toHaveProperty(key);
        });
    }
});

/**
 * Namespace-path access — verify that strings are reachable via the nested
 * namespace shape, not only the flat aliases.
 */
describe("uiStrings namespace-path access", () => {
    it("uiStrings.common.save resolves to the same value as uiStrings.save", () => {
        expect(uiStrings.common.save).toBe(uiStrings.save);
    });

    it("uiStrings.confirmDialog.areYouSure resolves to the same value as uiStrings.areYouSure", () => {
        expect(uiStrings.confirmDialog.areYouSure).toBe(uiStrings.areYouSure);
    });

    it("uiStrings.confirm is a pure LocaleValue with en='Confirm' and es='Confirmar'", () => {
        expect(typeof uiStrings.confirm.en).toBe("string");
        expect(uiStrings.confirm.en).toBe("Confirm");
        expect(typeof uiStrings.confirm.es).toBe("string");
        expect(uiStrings.confirm.es).toBe("Confirmar");
    });

    it("uiStrings.create is a pure LocaleValue with en='Create' and es='Crear'", () => {
        expect(typeof uiStrings.create.en).toBe("string");
        expect(uiStrings.create.en).toBe("Create");
        expect(typeof uiStrings.create.es).toBe("string");
        expect(uiStrings.create.es).toBe("Crear");
    });

    it("uiStrings.quickMenu.moreActions resolves to the same value as uiStrings.moreActions", () => {
        expect(uiStrings.quickMenu.moreActions).toBe(uiStrings.moreActions);
    });

    it("uiStrings.nav.home has en and es values", () => {
        expect(typeof uiStrings.nav.home.en).toBe("string");
        expect(typeof uiStrings.nav.home.es).toBe("string");
        expect(uiStrings.nav.home.en.length).toBeGreaterThan(0);
        expect(uiStrings.nav.home.es.length).toBeGreaterThan(0);
    });

    it("uiStrings.auth.signInWithGoogle has en and es values", () => {
        expect(typeof uiStrings.auth.signInWithGoogle.en).toBe("string");
        expect(typeof uiStrings.auth.signInWithGoogle.es).toBe("string");
    });

    it("uiStrings.import.dryRunComplete has {{count}} token in en and es", () => {
        expect(uiStrings.import.dryRunComplete.en).toContain("{{count}}");
        expect(uiStrings.import.dryRunComplete.es).toContain("{{count}}");
    });

    it("uiStrings.import.importComplete has {{succeeded}} and {{failed}} tokens", () => {
        expect(uiStrings.import.importComplete.en).toContain("{{succeeded}}");
        expect(uiStrings.import.importComplete.en).toContain("{{failed}}");
        expect(uiStrings.import.importComplete.es).toContain("{{succeeded}}");
        expect(uiStrings.import.importComplete.es).toContain("{{failed}}");
    });

    it("uiStrings.notifications.notifications has en and es values", () => {
        expect(typeof uiStrings.notifications.notifications.en).toBe("string");
        expect(typeof uiStrings.notifications.notifications.es).toBe("string");
    });

    it("uiStrings.pwa.installTitle has en and es values", () => {
        expect(typeof uiStrings.pwa.installTitle.en).toBe("string");
        expect(typeof uiStrings.pwa.installTitle.es).toBe("string");
    });

    it("uiStrings.workspace.workspaceFrozenTitle has en and es values", () => {
        expect(typeof uiStrings.workspace.workspaceFrozenTitle.en).toBe("string");
        expect(typeof uiStrings.workspace.workspaceFrozenTitle.es).toBe("string");
    });
});
