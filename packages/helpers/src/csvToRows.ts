/**
 * Pure client-safe helper for mapping PapaParse CSV output to bulk-create rows.
 *
 * IMPORTANT: This file must never import from @moix197/server-helpers,
 * mongoose, or any backend-only package. It is imported by client components.
 *
 * Depends on papaparse for parsing; this module handles the post-parse mapping
 * and validation concerns (unrecognized headers, empty row filtering).
 */

/** A parsed CSV row mapped by header name. */
export type CsvRow = Record<string, string>;

/**
 * Result of mapping a CSV parse output to bulk-create rows.
 * - `rows` — rows with at least one non-empty value, keyed by header name
 * - `unrecognizedHeaders` — headers present in the CSV but absent from the
 *   known field keys set
 */
export interface CsvToRowsResult {
    rows: CsvRow[];
    unrecognizedHeaders: string[];
}

/**
 * Determines whether a row should be skipped.
 * A row is "empty" when every value is either an empty string or whitespace-only.
 */
function isEmptyRow(row: CsvRow): boolean {
    return Object.values(row).every(
        (v) => v === undefined || v === null || String(v).trim() === "",
    );
}

/**
 * Map the `data` array from a PapaParse `{ header: true }` parse result to an
 * array of non-empty rows, and detect headers not present in `knownFieldKeys`.
 *
 * @param data       - PapaParse `ParseResult<Record<string, string>>["data"]`
 * @param meta       - PapaParse `ParseResult["meta"]` — supplies `fields` for
 *                     header inspection even when all rows are empty
 * @param knownFieldKeys - Set of field names from the config's form definition;
 *                     any CSV header absent from this set is flagged as unrecognized
 */
export function csvToRows(
    data: Record<string, string>[],
    meta: { fields?: string[] },
    knownFieldKeys: Set<string>,
): CsvToRowsResult {
    const csvHeaders: string[] = meta.fields ?? (data.length > 0 ? Object.keys(data[0]) : []);

    const unrecognizedHeaders = csvHeaders.filter((h) => !knownFieldKeys.has(h));

    const rows = data.filter((row) => !isEmptyRow(row));

    return { rows, unrecognizedHeaders };
}
