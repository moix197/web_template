import { describe, it, expect, vi } from "vitest";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "../utils/validations";
import { createSelectValidator, createMultiSelectValidator } from "../utils/formTyping";

// Mirrors the shape of apps/base-app tenants / userTenants configs.
const industryField = {
    name: "industry",
    type: "select",
    validation: "text",
    options: [
        { value: "workshop", name: { en: "Repairs" } },
        { value: "kiosk", name: { en: "Kiosk" } },
    ],
};
const roleField = { name: "role", type: "select", validation: "text", options: "roles" };
const contactField = { name: "contact", type: "select", validation: "text", options: "contacts" };
const tagsField = {
    name: "tags",
    type: "multiSearchableSelect",
    validation: "text",
    options: ["a", "b"],
};
const sizeField = { name: "size", type: "select", validation: "text", required: false, options: ["s", "m"] };

const configs = {
    tenants: { forms: { create: { values: [industryField] } } },
    userTenants: { forms: { update: { values: [roleField] } } },
    misc: { forms: { update: { values: [tagsField, sizeField, contactField] } } },
};

const formByCategory = {
    tenants: configs.tenants.forms.create,
    userTenants: configs.userTenants.forms.update,
    misc: configs.misc.forms.update,
};

function validate(category: keyof typeof configs, values: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    const valueType = category === "tenants" ? "create" : "update";
    return validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs,
        category,
        values,
        validFields: formByCategory[category].values,
        valueType,
        ...extra,
    });
}

describe("static select options", () => {
    it("rejects an industry outside the public options (e.g. system)", () => {
        expect(() => validate("tenants", { industry: "system" })).toThrow("Invalid option selected");
    });

    it("accepts a publicly selectable industry", () => {
        expect(validate("tenants", { industry: "kiosk" })).toEqual({ industry: "kiosk" });
    });

    it("supports plain string option arrays (single and multi)", () => {
        expect(validate("misc", { size: "m", tags: ["a", "b"] })).toEqual({ size: "m", tags: ["a", "b"] });
        expect(() => validate("misc", { size: "xl" })).toThrow("Invalid option selected");
        expect(() => validate("misc", { tags: ["a", "zzz"] })).toThrow("Invalid options selected");
    });

    it("allows empty values on optional select fields", () => {
        expect(validate("misc", { size: "" })).toEqual({ size: "" });
    });

    it("string-array validators accept listed values only", () => {
        expect(createSelectValidator(["x"])("x")).toEqual({ err: false });
        expect(createSelectValidator(["x"])("y").err).toBe(true);
        expect(createMultiSelectValidator(["x", "y"])(["y"])).toEqual({ err: false });
    });
});

describe("dynamic options via injected resolver", () => {
    const resolveOptions = vi.fn((source: string) =>
        source === "roles" ? [{ value: "owner", name: "Owner" }, { value: "admin", name: "Admin" }] : undefined,
    );

    it("rejects a role that is not a role key of the tenant's industry", () => {
        expect(() => validate("userTenants", { role: "superadmin" }, { resolveOptions })).toThrow(
            "Invalid option selected",
        );
        expect(resolveOptions).toHaveBeenCalledWith("roles");
    });

    it("accepts a role key of the tenant's industry", () => {
        expect(validate("userTenants", { role: "admin" }, { resolveOptions })).toEqual({ role: "admin" });
    });

    it("keeps previous behaviour for sources the resolver cannot resolve", () => {
        const id = "64b000000000000000000001";
        expect(validate("misc", { contact: id }, { resolveOptions })).toEqual({ contact: id });
    });

    it("keeps previous behaviour when no resolver is injected", () => {
        expect(validate("userTenants", { role: "anything" })).toEqual({ role: "anything" });
    });
});
