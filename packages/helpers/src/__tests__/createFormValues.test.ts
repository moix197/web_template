import { describe, expect, it } from "vitest";
import { createFormValues } from "../configHelpers/readFormFields";
import type { CategoryFormsDef } from "../types/config/categoryConfigTypes";

type CreateForm = CategoryFormsDef["create"];

describe("createFormValues", () => {
    it("returns undefined for the `forms.create: []` quirk", () => {
        expect(createFormValues([] as unknown as CreateForm)).toBeUndefined();
    });

    it("returns undefined without a create form", () => {
        expect(createFormValues(undefined)).toBeUndefined();
    });

    it("returns the values of a create form object", () => {
        const values = [{ name: "title", type: "text" }];
        const create = { values } as unknown as CreateForm;
        expect(createFormValues(create)).toBe(values);
    });
});
