/**
 * Pure client-safe helper for bulk-create row validation.
 *
 * IMPORTANT: This file must never import from @moix197/server-helpers,
 * mongoose, or any backend-only package. It is imported by client components.
 */

export interface DataModelField {
    name: string;
    label?: string;
    validation?: string;
    required?: boolean;
    type?: string;
    [key: string]: unknown;
}

export interface BulkRowValidationResult {
    isValid: boolean;
    errors: Record<string, string>;
    strippedRow: Record<string, unknown>;
}

/**
 * Validate and strip a single bulk-create row against a flat dataModel field list.
 *
 * Rules:
 * - Extra fields (not present in dataModel) are stripped silently.
 * - Fields with `required: true` that are missing or empty return an error.
 * - Fields with `validation: "email"` that are present but malformed return an error.
 * - A guard error is returned when `rowIndex >= 100` (0-indexed, so rows 0–99 allowed).
 */
export function validateBulkRow(
    row: Record<string, unknown>,
    dataModel: readonly DataModelField[],
    rowIndex?: number,
): BulkRowValidationResult {
    if (typeof rowIndex === "number" && rowIndex >= 100) {
        return {
            isValid: false,
            errors: { _row: "Row index exceeds maximum of 100 items." },
            strippedRow: {},
        };
    }

    const allowedKeys = new Set(dataModel.map((f) => f.name));
    const strippedRow: Record<string, unknown> = {};
    const errors: Record<string, string> = {};

    // Keep only known fields
    for (const key of Object.keys(row)) {
        if (allowedKeys.has(key)) {
            strippedRow[key] = row[key];
        }
    }

    // Validate each field in the model
    for (const field of dataModel) {
        const value = strippedRow[field.name];
        const isEmpty =
            value === undefined ||
            value === null ||
            (typeof value === "string" && value.trim() === "");

        if (field.required && isEmpty) {
            errors[field.name] =
                `${field.label ?? field.name} is required.`;
            continue;
        }

        if (!isEmpty && field.validation === "email") {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (typeof value !== "string" || !emailRegex.test(value)) {
                errors[field.name] =
                    `${field.label ?? field.name} must be a valid email address.`;
            }
        }
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
        strippedRow,
    };
}
