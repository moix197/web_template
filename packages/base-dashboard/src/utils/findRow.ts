import { readProperty } from "@moix197/helpers";

/**
 * Where a row somebody sees is in the saved rows, or -1: by `_id`, because rows can
 * move between seeing and saving. A row without one (just added) counts by its place,
 * and only while there are `count` rows, when given.
 */
export function findRow(rows: readonly unknown[], row: unknown, index: number, count?: number): number {
    const id = readProperty(row, "_id");
    if (id) return rows.findIndex((saved) => String(readProperty(saved, "_id")) === String(id));
    return index < rows.length && (count === undefined || count === rows.length) ? index : -1;
}
