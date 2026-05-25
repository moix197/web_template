import { describe, it, expect } from "vitest";
import {
    validateBulkRow,
    type DataModelField,
} from "../bulkCreateValidation";

const baseModel: DataModelField[] = [
    { name: "displayName", label: "Name", required: true, validation: "text" },
    { name: "email", label: "Email", required: false, validation: "email" },
    { name: "kind", label: "Type", required: false, validation: "text" },
];

describe("validateBulkRow — valid row", () => {
    it("returns isValid: true and the stripped row when all required fields present", () => {
        const row = { displayName: "Alice", email: "alice@example.com", kind: "person" };
        const result = validateBulkRow(row, baseModel, 0);
        expect(result.isValid).toBe(true);
        expect(result.errors).toEqual({});
        expect(result.strippedRow).toEqual({
            displayName: "Alice",
            email: "alice@example.com",
            kind: "person",
        });
    });

    it("returns isValid: true when optional fields are omitted", () => {
        const row = { displayName: "Bob" };
        const result = validateBulkRow(row, baseModel, 0);
        expect(result.isValid).toBe(true);
        expect(result.errors).toEqual({});
    });
});

describe("validateBulkRow — missing required field", () => {
    it("returns isValid: false with an error for the missing field", () => {
        const row = { email: "bob@example.com" };
        const result = validateBulkRow(row, baseModel, 0);
        expect(result.isValid).toBe(false);
        expect(result.errors).toHaveProperty("displayName");
        expect(result.errors.displayName).toMatch(/required/i);
    });

    it("treats empty string as missing for required fields", () => {
        const row = { displayName: "   ", email: "test@example.com" };
        const result = validateBulkRow(row, baseModel, 0);
        expect(result.isValid).toBe(false);
        expect(result.errors).toHaveProperty("displayName");
    });
});

describe("validateBulkRow — extra fields stripped", () => {
    it("strips fields not in the dataModel", () => {
        const row = {
            displayName: "Carol",
            email: "carol@example.com",
            unknownField: "should be removed",
            __proto__: "attack",
        };
        const result = validateBulkRow(row, baseModel, 0);
        expect(result.isValid).toBe(true);
        expect(result.strippedRow).not.toHaveProperty("unknownField");
        expect(result.strippedRow).not.toHaveProperty("__proto__");
        expect(result.strippedRow).toHaveProperty("displayName");
    });
});

describe("validateBulkRow — email validation", () => {
    it("returns an error for a malformed email", () => {
        const row = { displayName: "Dave", email: "not-an-email" };
        const result = validateBulkRow(row, baseModel, 0);
        expect(result.isValid).toBe(false);
        expect(result.errors).toHaveProperty("email");
        expect(result.errors.email).toMatch(/valid email/i);
    });

    it("accepts a valid email", () => {
        const row = { displayName: "Eve", email: "eve@domain.org" };
        const result = validateBulkRow(row, baseModel, 0);
        expect(result.isValid).toBe(true);
        expect(result.errors).not.toHaveProperty("email");
    });
});

describe("validateBulkRow — >100 rows guard error", () => {
    it("returns a guard error when rowIndex is exactly 100", () => {
        const row = { displayName: "Frank" };
        const result = validateBulkRow(row, baseModel, 100);
        expect(result.isValid).toBe(false);
        expect(result.errors).toHaveProperty("_row");
        expect(result.errors._row).toMatch(/100/);
        expect(result.strippedRow).toEqual({});
    });

    it("returns a guard error when rowIndex exceeds 100", () => {
        const row = { displayName: "Grace" };
        const result = validateBulkRow(row, baseModel, 150);
        expect(result.isValid).toBe(false);
        expect(result.errors).toHaveProperty("_row");
    });

    it("does NOT trigger the guard for rowIndex 99 (last valid row)", () => {
        const row = { displayName: "Henry" };
        const result = validateBulkRow(row, baseModel, 99);
        expect(result.isValid).toBe(true);
        expect(result.errors).not.toHaveProperty("_row");
    });
});

describe("validateBulkRow — no rowIndex provided", () => {
    it("works without a rowIndex argument", () => {
        const row = { displayName: "Irene" };
        const result = validateBulkRow(row, baseModel);
        expect(result.isValid).toBe(true);
    });
});
