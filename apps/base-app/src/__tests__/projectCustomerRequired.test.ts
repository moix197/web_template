import { describe, expect, it } from "vitest";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import videography_projects from "@/data/config/videography_projects";

const CUSTOMER = "64b7f0c2a1b2c3d4e5f60718";
const fields = videography_projects.forms.create.values;

const validate = (values: Record<string, unknown>) =>
    validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: { projects: videography_projects },
        category: "projects",
        values,
        validFields: fields,
        valueType: "create",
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
