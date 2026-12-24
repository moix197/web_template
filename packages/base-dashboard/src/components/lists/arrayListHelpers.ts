import type { DashboardItem } from "../../types/dashboard.types";
import type { DashboardConfigMap } from "../../types/sections.types";

/** Stable empty record, so a missing `existingValues` does not change identity per render. */
export const EMPTY_VALUES: DashboardItem = {};

const NO_ROWS: readonly DashboardItem[] = [];

/**
 * `config[category].perm[category].create`. A role can read a related
 * category only through its parent scope, so `perm` or its entry for the
 * category may be missing: that means no create permission.
 */
export function readCreatePermission(
    config: DashboardConfigMap,
    category: string,
): boolean | undefined {
    return config[category]?.perm?.[category]?.create;
}

/** The category's rows are records to keep: `/api/delete` refuses them for everyone. */
export function isDeletePrevented(config: DashboardConfigMap, category: string): boolean {
    return config[category]?.preventDelete === true;
}

/** `value` holds rows: a related list, or the parent record's embedded array. */
export function isRowList(value: unknown): value is readonly DashboardItem[] {
    return Array.isArray(value);
}

/**
 * The ungrouped table's `data`: the rows when `value` is a list, else an
 * empty list (the section's array field is missing from the parent record).
 */
export function readTableRows(value: unknown): readonly DashboardItem[] {
    return isRowList(value) ? value : NO_ROWS;
}
