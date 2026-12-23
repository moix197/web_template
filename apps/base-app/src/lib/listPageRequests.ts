import type { BulkFetchRequest, ResolvedClientCategoryConfig } from "@moix197/dashboard";
import type { ClientCategoryConfig, CustomActionDisableConditionDef } from "@moix197/helpers";

/**
 * What a category list page asks the API for, from its config and URL state.
 * No React or browser code: the page builds its requests here, and the server
 * preload builds the same ones for a page opened without URL params.
 */
type ListConfig = Pick<ResolvedClientCategoryConfig | ClientCategoryConfig, "itemsTable" | "filters">;

export interface ListUrlState {
    filters: Readonly<Record<string, string>>;
    sortField: string;
    sortOrder: string;
    dateFilter: string;
    offset: number;
}

/** The list page's state when its URL has no params. */
export const DEFAULT_LIST_STATE: ListUrlState = {
    filters: {},
    sortField: "",
    sortOrder: "asc",
    dateFilter: "all",
    offset: 0,
};

/** Types of the non-text table columns, for the backend's type-aware filtering; null when all are text. */
function listFieldTypes(config: ListConfig | undefined): Record<string, string> | null {
    const types: Record<string, string> = {};
    for (const column of config?.itemsTable?.values ?? []) {
        if (typeof column === "string") continue; // a bare path is a text column
        const { type, value } = column;
        if (type && !["text", "isActive", "quickMenu"].includes(type)) types[String(value)] = type;
    }
    return Object.keys(types).length > 0 ? types : null;
}

/** The list read's `filters`: URL filters plus the reserved `_` tokens `parseFiltersAndSort` consumes. */
export function buildListFilters(
    config: ListConfig | undefined,
    { filters, sortField, sortOrder, dateFilter, offset }: ListUrlState,
): Record<string, unknown> {
    const merged: Record<string, unknown> = { ...filters };
    if (sortField) {
        merged._sort = sortField;
        merged._order = sortOrder;
    }
    const fieldTypes = listFieldTypes(config);
    if (fieldTypes) merged._fieldTypes = fieldTypes;
    // Only for non-"all", so an idle toggle produces no key (keeps bulk-fetch eligibility / cache key).
    if (dateFilter !== "all") merged._dateFilter = dateFilter;
    // Opt-in via `itemsTable.pageSize`: other categories keep loading the full collection.
    const pageSize = config?.itemsTable?.pageSize;
    if (pageSize) {
        merged._limit = String(pageSize);
        merged._offset = String(offset);
    }
    return merged;
}

/** Categories the row actions' disable conditions read (one condition or a list of them). */
export function disableConditionCategories(config: ListConfig | undefined): string[] {
    const categories = new Set<string>();
    config?.itemsTable?.customActions?.forEach(({ disableCondition }) => {
        if (!disableCondition) return;
        const conditions: readonly CustomActionDisableConditionDef[] = Array.isArray(disableCondition)
            ? disableCondition
            : [disableCondition];
        conditions.forEach((condition) => {
            if (condition?.category) categories.add(condition.category);
        });
    });
    return Array.from(categories);
}

/** The page has a fixed number of slots for disable-condition categories. */
export const DISABLE_CONDITION_SLOTS = 3;

/** The unfiltered lists the page loads in one bulk read; `mainCategory` only when it is unfiltered too. */
export function buildListBulkRequests(
    config: ListConfig | undefined,
    mainCategory: string | null,
): BulkFetchRequest[] {
    return [
        ...disableConditionCategories(config).slice(0, DISABLE_CONDITION_SLOTS),
        ...(config?.filters?.allowFilterByMember === true ? ["userTenants"] : []),
        ...(mainCategory ? [mainCategory] : []),
    ].map((category) => ({ category }));
}
