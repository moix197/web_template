import type { EmptyItemsTableColumn } from "@moix197/helpers";
import type { TableColumn, TableValue } from "./tableTypes";

/**
 * The column's definition. A bare-path column (`"a.b"`) is normalised to
 * `{ key: "a.b", value: "a.b" }`, so it reads, filters and sorts like the object form. An empty (`{}`) column
 * has no fields.
 */
export function columnDef(column: TableColumn): TableValue | EmptyItemsTableColumn {
    return typeof column === "string" ? { key: column, value: column } : column;
}

/**
 * The value path a definition's cells read. A missing one (e.g. a
 * `quickMenu` column) gives `"undefined"`, as `item[undefined]` did.
 */
export function columnPath(def: TableValue | EmptyItemsTableColumn | undefined): string {
    return String(def?.value);
}

/** The columns to iterate; no columns render no cells. */
export function columnsOrEmpty(
    columns: readonly TableColumn[] | undefined,
): readonly TableColumn[] {
    return columns ?? [];
}
