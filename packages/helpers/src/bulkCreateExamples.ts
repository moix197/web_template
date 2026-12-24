/**
 * Pure client-safe helpers for bulk-create example data generation.
 *
 * IMPORTANT: This file must never import from @moix197/server-helpers,
 * mongoose, or any backend-only package. It is imported by client components.
 */

import type { DataModelField } from "./bulkCreateValidation";

type SelectOption = { value: string; name?: string } | string;

function resolveOptionValue(opt: SelectOption): string {
    return typeof opt === "object" && opt !== null
        ? opt.value
        : String(opt);
}

function getOptionValues(field: DataModelField): string[] {
    // Unchecked: option entries come from developer config; only the array-ness is verified.
    const opts = field.options as SelectOption[] | undefined;
    if (!Array.isArray(opts) || opts.length === 0) return [];
    return opts.map(resolveOptionValue);
}

const MULTI_TYPES = new Set(["multiSearchableSelect", "multiValue"]);
const SELECT_TYPES = new Set([
    "select",
    "searchableSelect",
    "multiSearchableSelect",
    "multiValue",
]);

function exampleValueForField(
    field: DataModelField,
    rowIndex: number,
): unknown {
    const label = field.label ?? field.name;
    const values = getOptionValues(field);

    switch (field.type) {
        case "text":
            return `Example ${label} ${rowIndex + 1}`;
        case "number":
            return 100 + rowIndex;
        case "email":
            return `user${rowIndex + 1}@example.com`;
        case "select":
        case "searchableSelect": {
            if (values.length > 0) {
                return values[rowIndex % values.length];
            }
            return "";
        }
        case "multiSearchableSelect":
        case "multiValue": {
            if (values.length > 0) {
                const start = rowIndex % values.length;
                const picked = [values[start]];
                if (values.length > 1) {
                    picked.push(values[(start + 1) % values.length]);
                }
                return picked;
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
 * Rows cycle through available option values so each row differs.
 */
export function generateExampleRows(
    fields: readonly DataModelField[],
    count = 2,
): Record<string, unknown>[] {
    const userFields = fields.filter((f) => f.type !== "calculated");
    if (userFields.length === 0) return [];

    return Array.from({ length: count }, (_, rowIndex) => {
        const row: Record<string, unknown> = {};
        for (const field of userFields) {
            row[field.name] = exampleValueForField(field, rowIndex);
        }
        return row;
    });
}

/**
 * Returns a skeleton string for the JSON textarea placeholder.
 * Uses JSON-with-comments style so users see both the expected format
 * and the available values for select/multi-select fields.
 * Not valid JSON — intended only as a placeholder hint.
 */
export function generateJsonSkeleton(fields: readonly DataModelField[]): string {
    const userFields = fields.filter((f) => f.type !== "calculated");
    if (userFields.length === 0) return "[]";

    const lines: string[] = ["[", "  {"];
    const lastIdx = userFields.length - 1;

    for (const [i, field] of userFields.entries()) {
        const comma = i < lastIdx ? "," : "";
        const values = getOptionValues(field);
        const isMulti = MULTI_TYPES.has(field.type ?? "");
        const hasOptions = values.length > 0;

        let valuePart: string;
        let comment = "";

        if (field.type === "number") {
            valuePart = "0";
        } else if (isMulti) {
            valuePart = hasOptions ? `["${values[0]}"]` : "[]";
            if (hasOptions) {
                comment = `  // Available: ${values.map((v) => `"${v}"`).join(", ")}`;
            }
        } else if (SELECT_TYPES.has(field.type ?? "")) {
            valuePart = hasOptions ? `"${values[0]}"` : `""`;
            if (hasOptions && values.length > 1) {
                comment = `  // Available: ${values.map((v) => `"${v}"`).join(", ")}`;
            }
        } else {
            valuePart = `""`;
        }

        lines.push(`    "${field.name}": ${valuePart}${comma}${comment}`);
    }

    lines.push("  }", "]");
    return lines.join("\n");
}

/**
 * Escape a CSV cell value per RFC 4180.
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
 * Rows cycle through available option values.
 */
export function generateCsvTemplate(
    fields: readonly DataModelField[],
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
