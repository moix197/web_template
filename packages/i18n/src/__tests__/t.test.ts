import { describe, it, expect } from "vitest";
import { translateString } from "../t";
import type { TranslatableString } from "../types";

/** Simulates a value from untyped JS that bypasses the declared parameter type. */
function untypedRuntimeValue(value: unknown): TranslatableString {
    return value as TranslatableString;
}

describe("translateString()", () => {
    describe("plain string passthrough", () => {
        it("returns a plain string as-is regardless of locale", () => {
            expect(translateString("Name", "en")).toBe("Name");
            expect(translateString("Name", "es")).toBe("Name");
            expect(translateString("Name", "fr")).toBe("Name");
        });

        it("returns an empty string as-is", () => {
            expect(translateString("", "en")).toBe("");
        });
    });

    describe("locale object resolution", () => {
        it("returns the value for the requested locale", () => {
            const value = { en: "Name", es: "Nombre" };
            expect(translateString(value, "es")).toBe("Nombre");
        });

        it("returns the en value when the requested locale exists", () => {
            const value = { en: "Name", es: "Nombre" };
            expect(translateString(value, "en")).toBe("Name");
        });

        it("falls back to en when the requested locale is missing", () => {
            const value = { en: "Name", es: "Nombre" };
            expect(translateString(value, "fr")).toBe("Name");
        });

        it("falls back to empty string when neither locale nor en exists", () => {
            const value = { de: "Name" };
            expect(translateString(value, "fr")).toBe("");
        });

        it("returns en fallback when object has only en key", () => {
            const value = { en: "Name" };
            expect(translateString(value, "es")).toBe("Name");
        });
    });

    describe("nullish and non-string/non-object values", () => {
        it("returns empty string for null", () => {
            expect(translateString(null, "en")).toBe("");
        });

        it("returns empty string for undefined", () => {
            expect(translateString(undefined, "en")).toBe("");
        });

        it("returns empty string for a number from untyped JS callers", () => {
            expect(translateString(untypedRuntimeValue(0), "en")).toBe("");
        });

        it("returns empty string for a boolean from untyped JS callers", () => {
            expect(translateString(untypedRuntimeValue(false), "en")).toBe("");
        });
    });
});
