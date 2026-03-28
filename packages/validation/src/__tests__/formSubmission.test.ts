import { describe, it, expect } from "vitest";
import { validate, bulkValidate } from "../utils/formSubmission";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "../utils/validations";

// ─── validate (single field) ─────────────────────────────────────────

describe("validate", () => {
    it("passes valid text field", () => {
        const result = validate(
            "title",
            "My Project",
            {},
            { title: "text" }
        );
        expect(result.err).toBe(false);
    });

    it("fails empty required text field", () => {
        const result = validate("title", "", {}, { title: "text" });
        expect(result.err).toBe(true);
        expect(result.result.length).toBeGreaterThan(0);
    });

    it("fails field with no validation rules (security: fail-closed)", () => {
        const result = validate(
            "unknownField",
            "value",
            {},
            { unknownField: "nonexistentType" }
        );
        expect(result.err).toBe(true);
    });

    it("fails field not in validation map and not a parent", () => {
        const result = validate("rogue", "value", {}, {});
        expect(result.err).toBe(true);
    });

    it("passes parent object of nested fields", () => {
        const result = validate(
            "event",
            { location: { name: "NYC" } },
            {},
            { "event.location.name": "text" }
        );
        expect(result.err).toBe(false);
    });

    it("passes optional field with empty value", () => {
        const result = validate(
            "notes",
            "",
            {},
            { notes: { validation: "text", required: false } }
        );
        expect(result.err).toBe(false);
    });

    it("validates optional field when value is provided", () => {
        // valid value for optional field
        const valid = validate(
            "notes",
            "Some notes",
            {},
            { notes: { validation: "text", required: false } }
        );
        expect(valid.err).toBe(false);

        // XSS attempt should still fail even for optional field
        const invalid = validate(
            "notes",
            "<script>alert(1)</script>",
            {},
            { notes: { validation: "text", required: false } }
        );
        expect(invalid.err).toBe(true);
    });

    it("passes valid email field", () => {
        const result = validate(
            "email",
            "user@test.com",
            {},
            { email: "email" }
        );
        expect(result.err).toBe(false);
    });

    it("fails invalid email field", () => {
        const result = validate(
            "email",
            "not-an-email",
            {},
            { email: "email" }
        );
        expect(result.err).toBe(true);
    });
});

// ─── bulkValidate ────────────────────────────────────────────────────

describe("bulkValidate", () => {
    it("returns empty array when all fields valid", () => {
        const result = bulkValidate(
            { title: "Test", email: "a@b.com" },
            { title: "text", email: "email" }
        );
        expect(result).toEqual([]);
    });

    it("returns errors for invalid fields", () => {
        const result = bulkValidate(
            { title: "", email: "bad" },
            { title: "text", email: "email" }
        );
        expect(result.length).toBeGreaterThan(0);
        expect(result.every((e: any) => e.err)).toBe(true);
    });

    it("validates nested fields via dot notation", () => {
        const result = bulkValidate(
            { event: { location: { name: "NYC" } } },
            { "event.location.name": "text" }
        );
        expect(result).toEqual([]);
    });
});

// ─── validateValuesFromDataModelAndReturnOnlyValidOnes ────────────────

describe("validateValuesFromDataModelAndReturnOnlyValidOnes", () => {
    // Minimal config structure matching what the codebase expects
    const configs: Record<string, any> = {
        projects: {
            forms: {
                update: {
                    values: [
                        { name: "title", validation: "text" },
                        { name: "status", validation: "text" },
                    ],
                },
                new: {
                    values: [
                        { name: "title", validation: "text" },
                        { name: "description", validation: "textAllowEmptyString" },
                    ],
                },
            },
        },
    };

    it("returns validated subset of provided values", () => {
        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "projects",
            values: { title: "My Project", status: "active" },
            validFields: configs.projects.forms.update.values,
        });
        expect(result).toHaveProperty("title", "My Project");
        expect(result).toHaveProperty("status", "active");
    });

    it("strips extra fields not in validFields (whitelist)", () => {
        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "projects",
            values: {
                title: "Test",
                status: "active",
                hackerField: "injected",
                __proto__: "evil",
            },
            validFields: configs.projects.forms.update.values,
        });
        expect(result).not.toHaveProperty("hackerField");
        expect(result).not.toHaveProperty("__proto__");
    });

    it("throws when category not in configs", () => {
        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs,
                category: "nonexistent",
                values: { title: "Test" },
                validFields: [],
            })
        ).toThrow();
    });

    it("throws when no valid fields are provided", () => {
        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs,
                category: "projects",
                values: {},
                validFields: configs.projects.forms.update.values,
            })
        ).toThrow("No valid fields provided");
    });

    it("throws when required field is empty", () => {
        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs,
                category: "projects",
                values: { title: "" },
                validFields: configs.projects.forms.update.values,
            })
        ).toThrow();
    });

    it("passes optional field with empty value", () => {
        const configsWithOptional: Record<string, any> = {
            tasks: {
                forms: {
                    update: {
                        values: [
                            { name: "title", validation: "text" },
                            {
                                name: "notes",
                                validation: "textAllowEmptyString",
                                required: false,
                            },
                        ],
                    },
                },
            },
        };

        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs: configsWithOptional,
            category: "tasks",
            values: { title: "My Task", notes: "" },
            validFields: configsWithOptional.tasks.forms.update.values,
        });
        expect(result).toHaveProperty("title", "My Task");
    });

    it("converts date strings to Date objects", () => {
        const configsWithDate: Record<string, any> = {
            events: {
                forms: {
                    update: {
                        values: [
                            { name: "eventDate", validation: "date" },
                        ],
                    },
                },
            },
        };

        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs: configsWithDate,
            category: "events",
            values: { eventDate: "2025-06-15" },
            validFields: configsWithDate.events.forms.update.values,
        });
        expect(result.eventDate).toBeInstanceOf(Date);
    });

    it("validates only provided fields on partial update", () => {
        // Only send title, not status — should still pass
        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "projects",
            values: { title: "Updated Title" },
            validFields: configs.projects.forms.update.values,
        });
        expect(result).toHaveProperty("title", "Updated Title");
        expect(result).not.toHaveProperty("status");
    });
});
