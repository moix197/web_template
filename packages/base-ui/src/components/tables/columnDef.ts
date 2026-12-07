import type { EmptyItemsTableColumn } from "@moix197/helpers";
import type { TableColumn, TableValue } from "./tableTypes";

/**
 * The column's definition; a bare-path column has none, so its fields read as
 * `undefined` (as `"name".type` / `"name".value` did), like an empty column's.
 */
export function columnDef(column: TableColumn): TableValue | EmptyItemsTableColumn | undefined {
    return typeof column === "string" ? undefined : column;
}

/**
 * The value path a definition's cells read. A missing one gives `"undefined"`:
 * `item[undefined]` / `getNestedValue(item, undefined)` read that key too.
 */
export function columnPath(def: TableValue | EmptyItemsTableColumn | undefined): string {
    return String(def?.value);
}

/** The columns where they were iterated directly: `undefined` throws `message`, as that read did. */
export function requireColumns(
    columns: readonly TableColumn[] | undefined,
    message: string,
): readonly TableColumn[] {
    if (columns === undefined) throw new TypeError(message);
    return columns;
}
