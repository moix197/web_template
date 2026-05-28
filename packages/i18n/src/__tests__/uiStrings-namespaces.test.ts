import { describe, it, expect } from "vitest";
import { uiStrings } from "../uiStrings";

// ---------------------------------------------------------------------------
// Expected namespace names (every key declared in the restructured shape)
// ---------------------------------------------------------------------------
const EXPECTED_NAMESPACES = [
    "common",
    "forms",
    "confirm",
    "create",
    "nav",
    "notifications",
    "status",
    "auth",
    "preferences",
    "pwa",
    "import",
    "workspace",
    "quickMenu",
    "files",
] as const;

/**
 * "confirm" and "create" are dual-purpose namespaces: they carry top-level
 * `en`/`es` strings (for the legacy flat alias) in addition to sub-keys that
 * are themselves locale objects.  The completeness check must skip the raw
 * `en`/`es` string entries on these two namespaces.
 */
const DUAL_PURPOSE_NAMESPACES = new Set(["confirm", "create"]);

// ---------------------------------------------------------------------------
// Flat aliases that must remain on uiStrings for backward compatibility.
// "confirm" and "create" are dual-purpose: they ARE their namespace objects,
// which carry top-level `en`/`es` strings.
// ---------------------------------------------------------------------------
const FLAT_ALIAS_TO_NAMESPACE: Record<string, [string, string] | "dual"> = {
    save:                ["common",    "save"],
    cancel:              ["common",    "cancel"],
    delete:              ["common",    "delete"],
    /** confirm IS the confirm namespace — carries en/es at top level */
    confirm:             "dual",
    edit:                ["common",    "edit"],
    view:                ["common",    "view"],
    back:                ["common",    "back"],
    next:                ["common",    "next"],
    remove:              ["common",    "remove"],
    /** create IS the create namespace — carries en/es at top level */
    create:              "dual",
    selectAnOption:      ["forms",     "selectAnOption"],
    searchOptions:       ["forms",     "searchOptions"],
    noOptionsFound:      ["forms",     "noOptionsFound"],
    filterBy:            ["forms",     "filterBy"],
    createNew:           ["create",    "createNew"],
    bulkCreate:          ["create",    "bulkCreate"],
    singleItem:          ["create",    "singleItem"],
    loading:             ["common",    "loading"],
    noResults:           ["common",    "noResults"],
    noResultsFor:        ["common",    "noResultsFor"],
    noRelatedItemsFound: ["common",    "noRelatedItemsFound"],
    areYouSure:          ["confirm",   "areYouSure"],
    areYouSureDelete:    ["confirm",   "areYouSureDelete"],
    yesImSure:           ["confirm",   "yesImSure"],
    noCancel:            ["confirm",   "noCancel"],
    moreActions:         ["quickMenu", "moreActions"],
    moveUp:              ["quickMenu", "moveUp"],
    moveDown:            ["quickMenu", "moveDown"],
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
//    (skips the raw string `en`/`es` entries on dual-purpose namespaces)
// ---------------------------------------------------------------------------
describe("uiStrings namespaces — bilingual completeness", () => {
    for (const ns of EXPECTED_NAMESPACES) {
        describe(`namespace: "${ns}"`, () => {
            const nsObj = (uiStrings as Record<string, Record<string, unknown>>)[ns];

            // For dual-purpose namespaces, skip the bare string "en"/"es" entries.
            const subKeys = Object.keys(nsObj ?? {}).filter((k) => {
                if (!DUAL_PURPOSE_NAMESPACES.has(ns)) return true;
                return k !== "en" && k !== "es";
            });

            it(`has at least one sub-key`, () => {
                expect(subKeys.length).toBeGreaterThan(0);
            });

            for (const key of subKeys) {
                describe(`key: "${ns}.${key}"`, () => {
                    it(`has a non-empty English value`, () => {
                        const entry = nsObj[key] as Record<string, string>;
                        expect(typeof entry.en).toBe("string");
                        expect(entry.en.length).toBeGreaterThan(0);
                    });

                    it(`has a non-empty Spanish value`, () => {
                        const entry = nsObj[key] as Record<string, string>;
                        expect(typeof entry.es).toBe("string");
                        expect(entry.es.length).toBeGreaterThan(0);
                    });
                });
            }
        });
    }
});

// ---------------------------------------------------------------------------
// 3. Flat aliases resolve to the correct values
//    - Regular aliases: same object reference as namespace sub-key
//    - Dual-purpose aliases ("confirm", "create"): IS the namespace object
//      AND carries top-level `en`/`es` strings
// ---------------------------------------------------------------------------
describe("uiStrings flat aliases — correctness", () => {
    for (const [alias, mapping] of Object.entries(FLAT_ALIAS_TO_NAMESPACE)) {
        if (mapping === "dual") {
            it(`uiStrings.${alias} carries en and es strings (dual-purpose namespace)`, () => {
                const entry = (uiStrings as Record<string, Record<string, unknown>>)[alias];
                expect(typeof entry.en).toBe("string");
                expect((entry.en as string).length).toBeGreaterThan(0);
                expect(typeof entry.es).toBe("string");
                expect((entry.es as string).length).toBeGreaterThan(0);
            });
        } else {
            const [ns, key] = mapping;
            it(`uiStrings.${alias} === uiStrings.${ns}.${key}`, () => {
                const flatValue = (uiStrings as Record<string, unknown>)[alias];
                const nsValue = getNamespaceKey(ns, key);
                expect(flatValue).toBe(nsValue);
            });
        }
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
// 5. Dual-purpose namespaces: sub-keys are still accessible
// ---------------------------------------------------------------------------
describe("uiStrings dual-purpose namespaces — sub-key access", () => {
    it("uiStrings.confirm.areYouSure is a locale value", () => {
        expect(typeof uiStrings.confirm.areYouSure.en).toBe("string");
        expect(typeof uiStrings.confirm.areYouSure.es).toBe("string");
    });

    it("uiStrings.confirm.confirm is a locale value", () => {
        expect(typeof uiStrings.confirm.confirm.en).toBe("string");
        expect(typeof uiStrings.confirm.confirm.es).toBe("string");
    });

    it("uiStrings.create.createNew is a locale value", () => {
        expect(typeof uiStrings.create.createNew.en).toBe("string");
        expect(typeof uiStrings.create.createNew.es).toBe("string");
    });

    it("uiStrings.create.bulkCreate is a locale value", () => {
        expect(typeof uiStrings.create.bulkCreate.en).toBe("string");
        expect(typeof uiStrings.create.bulkCreate.es).toBe("string");
    });
});
