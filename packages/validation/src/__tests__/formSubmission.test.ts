import { describe, it, expect } from "vitest";
import { validate, bulkValidate } from "../utils/formSubmission";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "../utils/validations";
import type { ValidationRules } from "../utils/formSubmission";

// ─── Type-level: bare strings are no longer allowed ─────────────────

// @ts-expect-error bare strings are no longer part of ValidationRules type
const _shouldFailCompile: ValidationRules = { title: "text" };

// ─── validate (single field) ─────────────────────────────────────────

describe("validate", () => {
    it("passes valid text field", () => {
        const result = validate(
            "title",
            "My Project",
            {},
            { title: { validation: "text", required: true } }
        );
        expect(result.err).toBe(false);
    });

    it("fails empty required text field", () => {
        const result = validate("title", "", {}, { title: { validation: "text", required: true } });
        expect(result.err).toBe(true);
        expect(result.result.length).toBeGreaterThan(0);
    });

    it("fails field with no validation rules (security: fail-closed)", () => {
        const result = validate(
            "unknownField",
            "value",
            {},
            { unknownField: { validation: "nonexistentType", required: true } }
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
            { "event.location.name": { validation: "text", required: true } }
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
            { email: { validation: "email", required: true } }
        );
        expect(result.err).toBe(false);
    });

    it("fails invalid email field", () => {
        const result = validate(
            "email",
            "not-an-email",
            {},
            { email: { validation: "email", required: true } }
        );
        expect(result.err).toBe(true);
    });
});

// ─── bulkValidate ────────────────────────────────────────────────────

describe("bulkValidate", () => {
    it("returns empty array when all fields valid", () => {
        const result = bulkValidate(
            { title: "Test", email: "a@b.com" },
            { title: { validation: "text", required: true }, email: { validation: "email", required: true } }
        );
        expect(result).toEqual([]);
    });

    it("returns errors for invalid fields", () => {
        const result = bulkValidate(
            { title: "", email: "bad" },
            { title: { validation: "text", required: true }, email: { validation: "email", required: true } }
        );
        expect(result.length).toBeGreaterThan(0);
        expect(result.every((e) => e.err)).toBe(true);
    });

    it("enforces the object depth limit on the real validation path", () => {
        // Regression: the table used to pass the whole payload as `maxDepth`,
        // which disabled the depth check.
        const result = bulkValidate(
            { meta: { a: { b: { c: { d: { e: 1 } } } } } },
            { meta: { validation: "object", required: true } }
        );
        expect(result).toHaveLength(1);
        expect(result[0]!.result[0]!.message).toContain("nesting too deep");
    });

    it("validates nested fields via dot notation", () => {
        const result = bulkValidate(
            { event: { location: { name: "NYC" } } },
            { "event.location.name": { validation: "text", required: true } }
        );
        expect(result).toEqual([]);
    });
});

// ─── validateValuesFromDataModelAndReturnOnlyValidOnes ────────────────

describe("validateValuesFromDataModelAndReturnOnlyValidOnes", () => {
    // Minimal config structure matching what the codebase expects
    const configs = {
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
        const configsWithOptional = {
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
        const configsWithDate = {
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

// ─── Phase 3: Boolean, Select, and End Date paths ──────────────────

describe("validate — boolean path", () => {
    const boolMeta = { validation: "boolean", required: true };

    it("passes true", () => {
        const result = validate("active", true, {}, { active: boolMeta });
        expect(result.err).toBe(false);
    });

    it("passes false", () => {
        const result = validate("active", false, {}, { active: boolMeta });
        expect(result.err).toBe(false);
    });

    it('rejects "yes"', () => {
        const result = validate("active", "yes", {}, { active: boolMeta });
        expect(result.err).toBe(true);
    });

    it("rejects 0", () => {
        const result = validate("active", 0, {}, { active: boolMeta });
        expect(result.err).toBe(true);
    });
});

describe("validate — select with static options", () => {
    const selectMeta = {
        validation: "text",
        required: true,
        type: "select",
        options: [
            { value: "USD", name: "US Dollar" },
            { value: "ARS", name: "Argentine Peso" },
        ],
    };

    it("passes a valid option", () => {
        const result = validate("currency", "USD", {}, { currency: selectMeta });
        expect(result.err).toBe(false);
    });

    it("rejects an invalid option", () => {
        const result = validate("currency", "FAKE", {}, { currency: selectMeta });
        expect(result.err).toBe(true);
    });

    it("rejects empty string (required)", () => {
        const result = validate("currency", "", {}, { currency: selectMeta });
        expect(result.err).toBe(true);
    });
});

describe("validate — searchableSelect with static options", () => {
    const meta = {
        validation: "text",
        required: true,
        type: "searchableSelect",
        options: [
            { value: "person", name: "Person" },
            { value: "organization", name: "Organization" },
        ],
    };

    it("passes a valid option", () => {
        const result = validate("contactType", "person", {}, { contactType: meta });
        expect(result.err).toBe(false);
    });

    it("rejects an invalid option", () => {
        const result = validate("contactType", "invalid", {}, { contactType: meta });
        expect(result.err).toBe(true);
    });
});

describe("validate — multiSearchableSelect with static options", () => {
    const meta = {
        validation: "text",
        required: true,
        type: "multiSearchableSelect",
        options: [
            { value: "lead", name: "Lead" },
            { value: "customer", name: "Customer" },
        ],
    };

    it("passes a valid array of options", () => {
        const result = validate("tags", ["lead"], {}, { tags: meta });
        expect(result.err).toBe(false);
    });

    it("rejects an array with an invalid option", () => {
        const result = validate("tags", ["invalid"], {}, { tags: meta });
        expect(result.err).toBe(true);
    });

    it("rejects non-array input", () => {
        const result = validate("tags", "lead", {}, { tags: meta });
        expect(result.err).toBe(true);
    });
});

describe("validate — select-like with string options (DB ref)", () => {
    const meta = {
        validation: "text",
        required: true,
        type: "searchableSelect",
        options: "contacts",
    };

    it("falls through to text validation — valid text passes", () => {
        const result = validate("contactId", "some-valid-text", {}, { contactId: meta });
        expect(result.err).toBe(false);
    });

    it("falls through to text validation — XSS is rejected", () => {
        const result = validate("contactId", "<script>", {}, { contactId: meta });
        expect(result.err).toBe(true);
    });
});

describe("validate — optional select empty", () => {
    const meta = {
        validation: "text",
        required: false,
        type: "select",
        options: [{ value: "USD", name: "US Dollar" }],
    };

    it("passes empty string for optional select", () => {
        const result = validate("currency", "", {}, { currency: meta });
        expect(result.err).toBe(false);
    });
});

describe("validate — end date path", () => {
    it("passes a valid future date", () => {
        const futureDate = new Date();
        futureDate.setFullYear(futureDate.getFullYear() + 1);
        const result = validate("end", futureDate, {}, { end: { validation: "end", required: true } });
        expect(result.err).toBe(false);
    });

    it("rejects empty string", () => {
        const result = validate("end", "", {}, { end: { validation: "end", required: true } });
        expect(result.err).toBe(true);
    });
});

// ─── Phase 4: options/type threading through validation map builder ─

describe("validateValuesFromDataModelAndReturnOnlyValidOnes — select threading", () => {
    it("top-level select field validates against static options", () => {
        const configs = {
            invoices: {
                forms: {
                    update: {
                        values: [
                            {
                                name: "currency",
                                validation: "text",
                                type: "select",
                                options: [
                                    { value: "USD", name: "US Dollar" },
                                    { value: "ARS", name: "Argentine Peso" },
                                ],
                            },
                        ],
                    },
                },
            },
        };

        // Valid option passes
        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "invoices",
            values: { currency: "USD" },
            validFields: configs.invoices.forms.update.values,
        });
        expect(result).toHaveProperty("currency", "USD");
    });

    it("top-level select field rejects invalid option", () => {
        const configs = {
            invoices: {
                forms: {
                    update: {
                        values: [
                            {
                                name: "currency",
                                validation: "text",
                                type: "select",
                                options: [
                                    { value: "USD", name: "US Dollar" },
                                ],
                            },
                        ],
                    },
                },
            },
        };

        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs,
                category: "invoices",
                values: { currency: "FAKE" },
                validFields: configs.invoices.forms.update.values,
            })
        ).toThrow();
    });

    it("array section select field validates against static options", () => {
        const configs = {
            orders: {
                forms: {
                    update: {
                        values: [{ name: "title", validation: "text" }],
                        arrayList: [
                            {
                                name: "items",
                                values: [
                                    {
                                        name: "size",
                                        validation: "text",
                                        type: "select",
                                        options: [
                                            { value: "S", name: "Small" },
                                            { value: "M", name: "Medium" },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                },
            },
        };

        // Valid array item passes
        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "orders",
            values: { items: [{ _id: "507f1f77bcf86cd799439011", isActive: true, size: "S" }] },
            validFields: configs.orders.forms.update.values,
            valueType: "update",
        });
        expect(result.items).toEqual([expect.objectContaining({ size: "S" })]);
    });

    it("array section select field rejects invalid option", () => {
        const configs = {
            orders: {
                forms: {
                    update: {
                        values: [{ name: "title", validation: "text" }],
                        arrayList: [
                            {
                                name: "items",
                                values: [
                                    {
                                        name: "size",
                                        validation: "text",
                                        type: "select",
                                        options: [
                                            { value: "S", name: "Small" },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                },
            },
        };

        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs,
                category: "orders",
                values: { items: [{ _id: "507f1f77bcf86cd799439011", isActive: true, size: "XL" }] },
                validFields: configs.orders.forms.update.values,
                valueType: "update",
            })
        ).toThrow();
    });

    it("non-select fields are unaffected by threading", () => {
        const configs = {
            tasks: {
                forms: {
                    update: {
                        values: [
                            { name: "title", validation: "text" },
                        ],
                    },
                },
            },
        };

        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "tasks",
            values: { title: "My Task" },
            validFields: configs.tasks.forms.update.values,
        });
        expect(result).toHaveProperty("title", "My Task");
    });
});

// ─── object rule: per-field depth and arrays ─────────────────────────

describe("object validation rule limits", () => {
    const depth3 = { a: { b: { c: { x: 1 } } } };
    const depth4 = { a: { b: { c: { d: { x: 1 } } } } };

    it("user-submitted object: depth 3 passes", () => {
        expect(bulkValidate({ meta: depth3 }, { meta: { validation: "object", required: true } })).toEqual([]);
    });

    it("user-submitted object: depth 4 fails with the default limit", () => {
        const result = bulkValidate({ meta: depth4 }, { meta: { validation: "object", required: true } });
        expect(result).toHaveLength(1);
        expect(result[0]!.result[0]!.message).toContain("nesting too deep (max 3 levels)");
    });

    it("user-submitted object: arrays are still rejected", () => {
        const result = bulkValidate({ meta: { tags: ["a"] } }, { meta: { validation: "object" } });
        expect(result).toHaveLength(1);
    });

    it("maxDepth on the rule raises the limit for that field only", () => {
        const rules = { big: { validation: "object", maxDepth: 6 }, small: { validation: "object", required: true } };
        const result = bulkValidate({ big: depth4, small: depth4 }, rules);
        expect(result.map((r) => r.name)).toEqual(["small"]);
    });

    it("allowArrays accepts arrays of primitives and objects, and counts array depth", () => {
        const rule = { validation: "object", maxDepth: 4, allowArrays: true };
        const ok = { items: [{ id: 1, tags: ["x", "y"] }, 2, null] };
        expect(bulkValidate({ payload: ok }, { payload: rule })).toEqual([]);

        const tooDeep = { l1: [{ l2: [{ l3: 1 }] }] };
        const result = bulkValidate({ payload: tooDeep }, { payload: { ...rule, maxDepth: 2 } });
        expect(result).toHaveLength(1);
    });

    it("allowArrays still rejects $ and __ keys inside array items", () => {
        const rule = { validation: "object", maxDepth: 8, allowArrays: true };
        const dollar = bulkValidate({ p: { items: [{ $ne: 1 }] } }, { p: rule });
        expect(dollar).toHaveLength(1);
        const proto = JSON.parse('{"items":[{"__proto__":{"x":1}}]}');
        expect(bulkValidate({ p: proto }, { p: rule })).toHaveLength(1);
    });

    it("allowArrays still enforces the size cap and rejects function items", () => {
        const rule = { validation: "object", maxDepth: 8, allowArrays: true };
        const big = { items: Array.from({ length: 2000 }, (_, i) => `value-${i}`) };
        expect(bulkValidate({ p: big }, { p: rule })).toHaveLength(1);
        expect(bulkValidate({ p: { items: [() => 1] } }, { p: rule })).toHaveLength(1);
    });

    it("maxDepth/allowArrays flow through validateValuesFromDataModelAndReturnOnlyValidOnes", () => {
        const values = [
            { name: "user", validation: "object", required: true },
            { name: "server", validation: "object", required: true, maxDepth: 8, allowArrays: true },
        ];
        const configs = { thing: { forms: { create: { values } } } };
        const payload = { server: { rows: [{ a: { b: { c: { d: 1 } } } }] } };
        const result = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "thing",
            values: payload,
            validFields: values,
            valueType: "create",
        });
        expect(result).toEqual(payload);
        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs,
                category: "thing",
                values: { user: payload.server },
                validFields: values,
                valueType: "create",
            }),
        ).toThrow();
    });
});
