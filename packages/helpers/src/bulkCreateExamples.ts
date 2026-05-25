/**
 * Pure client-safe helpers for bulk-create example data generation.
 *
 * IMPORTANT: This file must never import from @moix197/server-helpers,
 * mongoose, or any backend-only package. It is imported by client components.
 */

import type { DataModelField } from "./bulkCreateValidation";

type SelectOption = { value: string; name?: string } | string;

/**
 * Derive a single example value for a field based on its type.
 * `calculated` fields are excluded by the callers — this function will
 * still return `""` for them as a safe fallback.
 */
function exampleValueForField(field: DataModelField): unknown {
    const label = field.label ?? field.name;

    switch (field.type) {
        case "text":
            return `Example ${label}`;
        case "number":
            return 100;
        case "email":
            return "user@example.com";
        case "select":
        case "searchableSelect": {
            const opts = field.options as SelectOption[] | undefined;
            if (Array.isArray(opts) && opts.length > 0) {
                const first = opts[0];
                return typeof first === "object" && first !== null
                    ? (first as { value: string }).value
                    : String(first);
            }
            return "";
        }
        case "multiSearchableSelect":
        case "multiValue": {
            const opts = field.options as SelectOption[] | undefined;
            if (Array.isArray(opts) && opts.length > 0) {
                const values = opts.slice(0, 2).map((o) =>
                    typeof o === "object" && o !== null
                        ? (o as { value: string }).value
                        : String(o),
                );
                return values;
            }
            return [];
        }
        default:
            return "";
    }
}

/**
 * Returns an array of `count` sample rows for the given field definitions.
 * Fields with `type === "calculated"` are skipped.
 *
 * @param fields  - Array of DataModelField from `config[category].forms.create.values`
 * @param count   - Number of rows to generate (default 2)
 */
export function generateExampleRows(
    fields: DataModelField[],
    count = 2,
): Record<string, unknown>[] {
    const userFields = fields.filter((f) => f.type !== "calculated");

    if (userFields.length === 0) return [];

    return Array.from({ length: count }, () => {
        const row: Record<string, unknown> = {};
        for (const field of userFields) {
            row[field.name] = exampleValueForField(field);
        }
        return row;
    });
}

/**
 * Returns a pretty-printed JSON string representing a skeleton array with
 * one row of empty/type-appropriate defaults.
 * Fields with `type === "calculated"` are skipped.
 *
 * @param fields - Array of DataModelField from `config[category].forms.create.values`
 */
export function generateJsonSkeleton(fields: DataModelField[]): string {
    const userFields = fields.filter((f) => f.type !== "calculated");

    if (userFields.length === 0) return "[]";

    const isMultiType = (t: string | undefined) =>
        t === "multiSearchableSelect" || t === "multiValue";

    const skeleton: Record<string, unknown> = {};
    for (const field of userFields) {
        if (field.type === "number") {
            skeleton[field.name] = 0;
        } else if (isMultiType(field.type)) {
            const opts = field.options as SelectOption[] | undefined;
            if (Array.isArray(opts) && opts.length > 0) {
                const values = opts.map((o) =>
                    typeof o === "object" && o !== null
                        ? (o as { value: string }).value
                        : String(o),
                );
                skeleton[field.name] = values;
            } else {
                skeleton[field.name] = [];
            }
        } else {
            const opts = field.options as SelectOption[] | undefined;
            if (Array.isArray(opts) && opts.length > 0) {
                const values = opts.map((o) =>
                    typeof o === "object" && o !== null
                        ? (o as { value: string }).value
                        : String(o),
                );
                skeleton[field.name] = values.join(" | ");
            } else {
                skeleton[field.name] = "";
            }
        }
    }

    return JSON.stringify([skeleton], null, 2);
}

/**
 * Escape a CSV cell value: wrap in double-quotes if it contains a comma,
 * double-quote, or newline, and escape internal double-quotes.
 */
function escapeCsvCell(value: unknown): string {
    const str =
        value === null || value === undefined
            ? ""
            : Array.isArray(value)
              ? value.join("|")
              : String(value);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

/**
 * Returns a CSV string with a header row plus `count` example data rows.
 * Fields with `type === "calculated"` are skipped.
 *
 * @param fields - Array of DataModelField from `config[category].forms.create.values`
 * @param count  - Number of example rows to include (default 2)
 */
export function generateCsvTemplate(
    fields: DataModelField[],
    count = 2,
): string {
    const userFields = fields.filter((f) => f.type !== "calculated");

    if (userFields.length === 0) return "";

    const header = userFields.map((f) => escapeCsvCell(f.name)).join(",");
    const exampleRows = generateExampleRows(userFields, count);

    const dataLines = exampleRows.map((row) =>
        userFields.map((f) => escapeCsvCell(row[f.name])).join(","),
    );

    return [header, ...dataLines].join("\n");
}
