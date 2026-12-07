import { describe, it, expect } from "vitest";
import {
    resolveFieldDisplayValue,
    type ResolverField,
} from "../resolveFieldDisplayValue";

/**
 * Builds a minimal dashboard config for a single category whose `create` form
 * exposes one field. `options` is intentionally polymorphic so each test can
 * supply an array, a string-ref, null, or undefined.
 */
function makeConfig(
    category: string,
    fieldName: string,
    options: ResolverField["options"],
    { useUpdateForm = false }: { useUpdateForm?: boolean } = {}
) {
    const form = { values: [{ name: fieldName, options }] };
    return {
        [category]: {
            forms: useUpdateForm ? { update: form } : { create: form },
        },
    };
}

describe("resolveFieldDisplayValue", () => {
    const category = "members";
    const fieldPath = "status";

    it("(1) array HIT → option.name string", () => {
        const config = makeConfig(category, fieldPath, [
            { value: "active", name: "Active" },
            { value: "void", name: "Voided" },
        ]);
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("Active");
    });

    it("(2) array MISS → rawValue", () => {
        const config = makeConfig(category, fieldPath, [
            { value: "active", name: "Active" },
        ]);
        expect(
            resolveFieldDisplayValue(fieldPath, "pending", config, category)
        ).toBe("pending");
    });

    it("(3) i18n name {en,es} → name.en", () => {
        const config = makeConfig(category, fieldPath, [
            { value: "active", name: { en: "Active", es: "Activo" } },
        ]);
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("Active");
    });

    it("(4) i18n name, en missing → Object.values(name)[0]", () => {
        const config = makeConfig(category, fieldPath, [
            { value: "active", name: { es: "Activo", fr: "Actif" } },
        ]);
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("Activo");
    });

    it("(5) i18n name {} empty → rawValue", () => {
        const config = makeConfig(category, fieldPath, [
            { value: "active", name: {} },
        ]);
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("active");
    });

    it("(6) option with no name key → rawValue", () => {
        const config = makeConfig(category, fieldPath, [{ value: "active" }]);
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("active");
    });

    it("(7) options array with a non-object entry does not throw, resolves matching object normally", () => {
        const config = makeConfig(category, fieldPath, [
            "raw",
            { value: "active", name: "Active" },
        ]);
        expect(() =>
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).not.toThrow();
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("Active");
    });

    it('(8) STRING-REF options:"roles" → rawValue (regression guard)', () => {
        const config = makeConfig("invites", "role", "roles");
        expect(() =>
            resolveFieldDisplayValue("role", "admin", config, "invites")
        ).not.toThrow();
        expect(
            resolveFieldDisplayValue("role", "admin", config, "invites")
        ).toBe("admin");
    });

    it("(9) options null → rawValue", () => {
        const config = makeConfig(category, fieldPath, null);
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("active");
    });

    it("(10) options undefined → rawValue", () => {
        const config = makeConfig(category, fieldPath, undefined);
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("active");
    });

    it("(11) rawValue null → rawValue", () => {
        const config = makeConfig(category, fieldPath, [
            { value: "active", name: "Active" },
        ]);
        expect(
            resolveFieldDisplayValue(fieldPath, null, config, category)
        ).toBeNull();
    });

    it("(12) strict === / no coercion: rawValue 1 (number) vs value '1' (string) → MISS → rawValue", () => {
        const config = makeConfig(category, fieldPath, [
            { value: "1", name: "One" },
        ]);
        expect(
            resolveFieldDisplayValue(fieldPath, 1, config, category)
        ).toBe(1);
    });

    it("(13) field not found in config → rawValue", () => {
        const config = makeConfig(category, "otherField", [
            { value: "active", name: "Active" },
        ]);
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("active");
    });

    it("(14) field found via forms.update.values when forms.create absent → resolves", () => {
        const config = makeConfig(
            category,
            fieldPath,
            [{ value: "active", name: "Active" }],
            { useUpdateForm: true }
        );
        expect(
            resolveFieldDisplayValue(fieldPath, "active", config, category)
        ).toBe("Active");
    });
});
