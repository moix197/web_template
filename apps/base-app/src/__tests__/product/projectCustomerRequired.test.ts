import { describe, expect, it } from "vitest";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import videography_projects from "../../../../../packages/product/weddings/config/videography_projects";

const CUSTOMER = "64b7f0c2a1b2c3d4e5f60718";

const validate = (values: Record<string, unknown>, valueType: "create" | "update" = "create") =>
    validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: { projects: videography_projects },
        category: "projects",
        values,
        validFields: videography_projects.forms[valueType].values,
        valueType,
    });

describe("creating a project", () => {
    // The create hook copies the customer's name and email: without a customer it failed with a vague error.
    it("needs a customer", () => {
        expect(() => validate({ title: "Wedding", client: "" })).toThrow(/client/);
    });

    // The database needs a title: without one the server answered only "Validation failed".
    it("needs a title", () => {
        expect(() => validate({ title: "", client: CUSTOMER })).toThrow(/title/);
    });

    it("accepts the chosen customer", () => {
        expect(validate({ title: "Wedding", client: CUSTOMER })).toEqual({ title: "Wedding", client: CUSTOMER });
    });
});

describe("editing a project", () => {
    it.each(["title", "client"])("can't empty its %s", (field) => {
        expect(() => validate({ [field]: "" }, "update")).toThrow(new RegExp(field));
    });

    it("can change its title alone", () => {
        expect(validate({ title: "Ana & Luis 2027" }, "update")).toEqual({ title: "Ana & Luis 2027" });
    });
});
