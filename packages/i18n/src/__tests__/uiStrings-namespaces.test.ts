import { describe, it, expect } from "vitest";
import { uiStrings } from "../uiStrings";

// ---------------------------------------------------------------------------
// Expected namespace names (every key declared in the restructured shape)
// ---------------------------------------------------------------------------
const EXPECTED_NAMESPACES = [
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
    "queue",
    "billingAdmin",
    "workspace",
    "quickMenu",
    "files",
    "success",
    "dailySummary",
] as const;

// ---------------------------------------------------------------------------
// Flat aliases that must remain on uiStrings for backward compatibility.
// "confirm" and "create" are pure LocaleValue aliases pointing to the
// `confirm` sub-key in `confirmDialog` and the `create` sub-key in `creation`.
// ---------------------------------------------------------------------------
const FLAT_ALIAS_TO_NAMESPACE: Record<string, [string, string]> = {
    save:                ["common",         "save"],
    cancel:              ["common",         "cancel"],
    delete:              ["common",         "delete"],
    /** confirm → confirmDialog.confirm (pure LocaleValue) */
    confirm:             ["confirmDialog",  "confirm"],
    edit:                ["common",         "edit"],
    view:                ["common",         "view"],
    back:                ["common",         "back"],
    next:                ["common",         "next"],
    remove:              ["common",         "remove"],
    /** create → creation.create (pure LocaleValue) */
    create:              ["creation",       "create"],
    selectAnOption:      ["forms",          "selectAnOption"],
    searchOptions:       ["forms",          "searchOptions"],
    noOptionsFound:      ["forms",          "noOptionsFound"],
    filterBy:            ["forms",          "filterBy"],
    createNew:           ["creation",       "createNew"],
    bulkCreate:          ["creation",       "bulkCreate"],
    singleItem:          ["creation",       "singleItem"],
    loading:             ["common",         "loading"],
    noResults:           ["common",         "noResults"],
    noResultsFor:        ["common",         "noResultsFor"],
    noRelatedItemsFound: ["common",         "noRelatedItemsFound"],
    areYouSure:          ["confirmDialog",  "areYouSure"],
    areYouSureDelete:    ["confirmDialog",  "areYouSureDelete"],
    yesImSure:           ["confirmDialog",  "yesImSure"],
    noCancel:            ["confirmDialog",  "noCancel"],
    moreActions:         ["quickMenu",      "moreActions"],
    moveUp:              ["quickMenu",      "moveUp"],
    moveDown:            ["quickMenu",      "moveDown"],
};

// ---------------------------------------------------------------------------
// Helper — type-safe access to nested namespace keys
// ---------------------------------------------------------------------------
function getNamespaceKey(ns: string, key: string): unknown {
    const nsObj = (uiStrings as Record<string, Record<string, unknown>>)[ns];
    return nsObj?.[key];
}

// ---------------------------------------------------------------------------
// 1. Namespace existence
// ---------------------------------------------------------------------------
describe("uiStrings namespaces — existence", () => {
    for (const ns of EXPECTED_NAMESPACES) {
        it(`namespace "${ns}" exists and is an object`, () => {
            expect(uiStrings).toHaveProperty(ns);
            expect(typeof uiStrings[ns]).toBe("object");
            expect(uiStrings[ns]).not.toBeNull();
        });
    }
});

// ---------------------------------------------------------------------------
// 2. Every sub-key inside every namespace has non-empty `en` and `es` strings
// ---------------------------------------------------------------------------
describe("uiStrings namespaces — bilingual completeness", () => {
    for (const ns of EXPECTED_NAMESPACES) {
        describe(`namespace: "${ns}"`, () => {
            const nsObj = (uiStrings as Record<string, Record<string, unknown>>)[ns]!;

            const subKeys = Object.keys(nsObj ?? {});

            it(`has at least one sub-key`, () => {
                expect(subKeys.length).toBeGreaterThan(0);
            });

            for (const key of subKeys) {
                describe(`key: "${ns}.${key}"`, () => {
                    it(`has a non-empty English value`, () => {
                        const entry = nsObj[key] as Record<string, string>;
                        expect(typeof entry.en).toBe("string");
                        expect(entry.en!.length).toBeGreaterThan(0);
                    });

                    it(`has a non-empty Spanish value`, () => {
                        const entry = nsObj[key] as Record<string, string>;
                        expect(typeof entry.es).toBe("string");
                        expect(entry.es!.length).toBeGreaterThan(0);
                    });
                });
            }
        });
    }
});

// ---------------------------------------------------------------------------
// 3. Flat aliases resolve to the correct values (same object reference as
//    the corresponding namespace sub-key)
// ---------------------------------------------------------------------------
describe("uiStrings flat aliases — correctness", () => {
    for (const [alias, mapping] of Object.entries(FLAT_ALIAS_TO_NAMESPACE)) {
        const [ns, key] = mapping;
        it(`uiStrings.${alias} === uiStrings.${ns}.${key}`, () => {
            const flatValue = (uiStrings as Record<string, unknown>)[alias];
            const nsValue = getNamespaceKey(ns, key);
            expect(flatValue).toBe(nsValue);
        });
    }
});

// ---------------------------------------------------------------------------
// 4. All 28 required flat keys are present
// ---------------------------------------------------------------------------
describe("uiStrings flat aliases — presence", () => {
    for (const alias of Object.keys(FLAT_ALIAS_TO_NAMESPACE)) {
        it(`uiStrings has flat key "${alias}"`, () => {
            expect(uiStrings).toHaveProperty(alias);
        });
    }
});

// ---------------------------------------------------------------------------
// 5. Renamed namespaces: sub-keys are accessible via confirmDialog / creation
// ---------------------------------------------------------------------------
describe("uiStrings renamed namespaces — sub-key access", () => {
    it("uiStrings.confirmDialog.areYouSure is a locale value", () => {
        expect(typeof uiStrings.confirmDialog.areYouSure.en).toBe("string");
        expect(typeof uiStrings.confirmDialog.areYouSure.es).toBe("string");
    });

    it("uiStrings.confirmDialog.confirm is a locale value", () => {
        expect(typeof uiStrings.confirmDialog.confirm.en).toBe("string");
        expect(typeof uiStrings.confirmDialog.confirm.es).toBe("string");
    });

    it("uiStrings.creation.createNew is a locale value", () => {
        expect(typeof uiStrings.creation.createNew.en).toBe("string");
        expect(typeof uiStrings.creation.createNew.es).toBe("string");
    });

    it("uiStrings.creation.bulkCreate is a locale value", () => {
        expect(typeof uiStrings.creation.bulkCreate.en).toBe("string");
        expect(typeof uiStrings.creation.bulkCreate.es).toBe("string");
    });
});
