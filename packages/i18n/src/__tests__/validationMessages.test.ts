import { describe, it, expect } from "vitest";
import { validationMessages } from "../validationMessages";

/**
 * Confirms every key used in InputText.tsx exists in the validationMessages
 * dictionary with both `en` and `es` values.
 */

/**
 * Keys that are referenced in InputText.tsx via
 * `validationMessages["<key>"][locale]`.
 */
const KEYS_USED_IN_INPUT_TEXT = ["duplicateAdmin"] as const;

describe("validationMessages", () => {
    describe("dictionary completeness", () => {
        it("exports a non-empty dictionary", () => {
            expect(typeof validationMessages).toBe("object");
            expect(Object.keys(validationMessages).length).toBeGreaterThan(0);
        });

        for (const key of KEYS_USED_IN_INPUT_TEXT) {
            describe(`key: "${key}"`, () => {
                it("exists in the dictionary", () => {
                    expect(validationMessages[key]).toBeDefined();
                });

                it('has an "en" value that is a non-empty string', () => {
                    expect(typeof validationMessages[key]["en"]).toBe("string");
                    expect(validationMessages[key]["en"].length).toBeGreaterThan(0);
                });

                it('has an "es" value that is a non-empty string', () => {
                    expect(typeof validationMessages[key]["es"]).toBe("string");
                    expect(validationMessages[key]["es"].length).toBeGreaterThan(0);
                });

                it('"en" and "es" values are different (actual translations)', () => {
                    expect(validationMessages[key]["en"]).not.toBe(
                        validationMessages[key]["es"],
                    );
                });
            });
        }
    });

    describe("duplicateAdmin fallback pattern", () => {
        it("returns en value when locale is en", () => {
            const locale = "en";
            const msg =
                validationMessages["duplicateAdmin"][locale] ??
                validationMessages["duplicateAdmin"]["en"];
            expect(msg).toBe("That address is already an admin");
        });

        it("returns es value when locale is es", () => {
            const locale = "es";
            const msg =
                validationMessages["duplicateAdmin"][locale] ??
                validationMessages["duplicateAdmin"]["en"];
            expect(msg).toBe("Esa dirección ya es un administrador");
        });

        it("falls back to en when locale is unknown", () => {
            const locale = "fr";
            const msg =
                validationMessages["duplicateAdmin"][locale] ??
                validationMessages["duplicateAdmin"]["en"];
            expect(msg).toBe("That address is already an admin");
        });
    });
});
