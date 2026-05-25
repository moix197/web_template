import { describe, it, expect } from "vitest";
import {
    generateExampleRows,
    generateJsonSkeleton,
    generateCsvTemplate,
} from "../bulkCreateExamples";
import type { DataModelField } from "../bulkCreateValidation";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const textField: DataModelField = {
    name: "name",
    label: "Plan name",
    type: "text",
    validation: "text",
};

const numberField: DataModelField = {
    name: "price",
    label: "price",
    type: "number",
    validation: "number",
};

const emailField: DataModelField = {
    name: "email",
    label: "Email",
    type: "email",
    validation: "email",
};

const selectField: DataModelField = {
    name: "currency",
    label: "Currency",
    type: "select",
    validation: "text",
    options: [
        { value: "USD", name: "USD" },
        { value: "EUR", name: "EUR" },
    ],
};

const searchableSelectField: DataModelField = {
    name: "interval",
    label: "Interval",
    type: "searchableSelect",
    validation: "text",
    options: [
        { value: "once", name: "Once" },
        { value: "month", name: "Month" },
    ],
};

const multiValueField: DataModelField = {
    name: "tags",
    label: "Tags",
    type: "multiValue",
    validation: "textAllowEmptyString",
};

const multiSearchableSelectField: DataModelField = {
    name: "roles",
    label: "Roles",
    type: "multiSearchableSelect",
    validation: "text",
    options: [
        { value: "lead", name: "lead" },
        { value: "customer", name: "customer" },
        { value: "vendor", name: "vendor" },
    ],
};

const calculatedField: DataModelField = {
    name: "totalPrice",
    label: "Total Price (Auto-calculated)",
    type: "calculated",
    validation: "number",
};

const allFields: DataModelField[] = [
    textField,
    numberField,
    emailField,
    selectField,
    searchableSelectField,
    multiValueField,
    calculatedField,
];

// ---------------------------------------------------------------------------
// generateExampleRows
// ---------------------------------------------------------------------------

describe("generateExampleRows", () => {
    it("returns the requested number of rows (default 2)", () => {
        const rows = generateExampleRows(allFields);
        expect(rows).toHaveLength(2);
    });

    it("respects an explicit count", () => {
        const rows = generateExampleRows(allFields, 3);
        expect(rows).toHaveLength(3);
    });

    it("maps text fields to 'Example [Label]'", () => {
        const rows = generateExampleRows([textField], 1);
        expect(rows[0].name).toBe("Example Plan name");
    });

    it("maps number fields to 100", () => {
        const rows = generateExampleRows([numberField], 1);
        expect(rows[0].price).toBe(100);
    });

    it("maps email fields to 'user@example.com'", () => {
        const rows = generateExampleRows([emailField], 1);
        expect(rows[0].email).toBe("user@example.com");
    });

    it("maps select fields to the first option value", () => {
        const rows = generateExampleRows([selectField], 1);
        expect(rows[0].currency).toBe("USD");
    });

    it("maps searchableSelect fields to the first option value", () => {
        const rows = generateExampleRows([searchableSelectField], 1);
        expect(rows[0].interval).toBe("once");
    });

    it("maps multiSearchableSelect fields to an array of the first two option values", () => {
        const rows = generateExampleRows([multiSearchableSelectField], 1);
        expect(rows[0].roles).toEqual(["lead", "customer"]);
    });

    it("maps multiValue fields without options to an empty array", () => {
        const rows = generateExampleRows([multiValueField], 1);
        expect(rows[0].tags).toEqual([]);
    });

    it("skips calculated fields", () => {
        const rows = generateExampleRows(allFields, 1);
        expect(rows[0]).not.toHaveProperty("totalPrice");
    });

    it("returns empty array when all fields are calculated", () => {
        const rows = generateExampleRows([calculatedField], 1);
        expect(rows).toHaveLength(0);
    });

    it("returns empty array when fields array is empty", () => {
        const rows = generateExampleRows([], 3);
        expect(rows).toHaveLength(0);
    });

    it("each row has entries for every non-calculated field", () => {
        const rows = generateExampleRows(allFields, 1);
        const userFieldNames = allFields
            .filter((f) => f.type !== "calculated")
            .map((f) => f.name);
        for (const name of userFieldNames) {
            expect(rows[0]).toHaveProperty(name);
        }
    });
});

// ---------------------------------------------------------------------------
// generateJsonSkeleton
// ---------------------------------------------------------------------------

describe("generateJsonSkeleton", () => {
    it("returns valid JSON", () => {
        const skeleton = generateJsonSkeleton(allFields);
        expect(() => JSON.parse(skeleton)).not.toThrow();
    });

    it("returns an array with one object", () => {
        const parsed = JSON.parse(generateJsonSkeleton(allFields)) as unknown[];
        expect(Array.isArray(parsed)).toBe(true);
        expect(parsed).toHaveLength(1);
    });

    it("includes all non-calculated fields", () => {
        const parsed = JSON.parse(generateJsonSkeleton(allFields)) as Record<string, unknown>[];
        const userFieldNames = allFields
            .filter((f) => f.type !== "calculated")
            .map((f) => f.name);
        for (const name of userFieldNames) {
            expect(parsed[0]).toHaveProperty(name);
        }
    });

    it("excludes calculated fields", () => {
        const parsed = JSON.parse(generateJsonSkeleton(allFields)) as Record<string, unknown>[];
        expect(parsed[0]).not.toHaveProperty("totalPrice");
    });

    it("uses 0 as default for number fields", () => {
        const parsed = JSON.parse(generateJsonSkeleton([numberField])) as Record<string, unknown>[];
        expect(parsed[0].price).toBe(0);
    });

    it("uses empty string as default for text fields without options", () => {
        const parsed = JSON.parse(generateJsonSkeleton([textField])) as Record<string, unknown>[];
        expect(parsed[0].name).toBe("");
    });

    it("shows available options separated by pipe for select fields", () => {
        const parsed = JSON.parse(generateJsonSkeleton([selectField])) as Record<string, unknown>[];
        expect(parsed[0].currency).toBe("USD | EUR");
    });

    it("shows available options as an array for multiSearchableSelect fields", () => {
        const parsed = JSON.parse(generateJsonSkeleton([multiSearchableSelectField])) as Record<string, unknown>[];
        expect(parsed[0].roles).toEqual(["lead", "customer", "vendor"]);
    });

    it("returns '[]' when fields array is empty", () => {
        expect(generateJsonSkeleton([])).toBe("[]");
    });

    it("returns '[]' when all fields are calculated", () => {
        expect(generateJsonSkeleton([calculatedField])).toBe("[]");
    });

    it("is pretty-printed (contains newlines)", () => {
        const skeleton = generateJsonSkeleton([textField]);
        expect(skeleton).toContain("\n");
    });
});

// ---------------------------------------------------------------------------
// generateCsvTemplate
// ---------------------------------------------------------------------------

describe("generateCsvTemplate", () => {
    it("returns empty string when fields array is empty", () => {
        expect(generateCsvTemplate([])).toBe("");
    });

    it("returns empty string when all fields are calculated", () => {
        expect(generateCsvTemplate([calculatedField])).toBe("");
    });

    it("header row matches field names", () => {
        const csv = generateCsvTemplate([textField, numberField, emailField], 0);
        const lines = csv.split("\n");
        expect(lines[0]).toBe("name,price,email");
    });

    it("generates the correct number of data rows (default 2)", () => {
        const csv = generateCsvTemplate([textField, numberField]);
        const lines = csv.split("\n");
        // 1 header + 2 data rows
        expect(lines).toHaveLength(3);
    });

    it("generates the correct number of data rows for explicit count", () => {
        const csv = generateCsvTemplate([textField], 3);
        const lines = csv.split("\n");
        // 1 header + 3 data rows
        expect(lines).toHaveLength(4);
    });

    it("excludes calculated fields from header", () => {
        const csv = generateCsvTemplate([textField, calculatedField, numberField], 0);
        const header = csv.split("\n")[0];
        expect(header).not.toContain("totalPrice");
        expect(header).toBe("name,price");
    });

    it("data rows have the same number of columns as the header", () => {
        const csv = generateCsvTemplate(allFields, 2);
        const lines = csv.split("\n");
        const colCount = lines[0].split(",").length;
        for (const line of lines.slice(1)) {
            // Simple column count check (works for non-quoted values)
            expect(line.split(",").length).toBe(colCount);
        }
    });

    it("wraps values containing commas in double quotes", () => {
        const commaField: DataModelField = {
            name: "desc",
            label: "a,b",
            type: "text",
        };
        const csv = generateCsvTemplate([commaField], 1);
        const dataLine = csv.split("\n")[1];
        // Example value will be "Example a,b" which contains a comma
        expect(dataLine.startsWith('"')).toBe(true);
    });
});
