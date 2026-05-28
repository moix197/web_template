import { describe, it, expect } from "vitest";
import { uiStrings } from "../uiStrings";

/**
 * Completeness guard: every key in the uiStrings dictionary must have
 * both an "en" and an "es" value, and neither may be an empty string.
 *
 * This prevents accidental key deletion and ensures the dictionary is
 * always bilingual before any component imports it.
 */
describe("uiStrings completeness", () => {
    const keys = Object.keys(uiStrings);

    it("exports at least one key", () => {
        expect(keys.length).toBeGreaterThan(0);
    });

    for (const key of keys) {
        describe(`key: "${key}"`, () => {
            it("has an English value", () => {
                expect(typeof uiStrings[key].en).toBe("string");
                expect(uiStrings[key].en.length).toBeGreaterThan(0);
            });

            it("has a Spanish value", () => {
                expect(typeof uiStrings[key].es).toBe("string");
                expect(uiStrings[key].es.length).toBeGreaterThan(0);
            });
        });
    }
});

/**
 * Spot-check specific keys that are used in modified components.
 * These tests fail explicitly if a key is accidentally renamed or removed.
 */
describe("uiStrings required keys", () => {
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
        it(`contains key "${key}"`, () => {
            expect(uiStrings).toHaveProperty(key);
        });
    }
});
