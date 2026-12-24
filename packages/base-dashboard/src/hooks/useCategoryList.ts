"use client";

import { useCallback, useContext, useState } from "react";
import { DashboardDataContext } from "../providers/dashboardDataContext";
import { buildCacheKey } from "../utils/cacheKeys";
import { useAssignedItems } from "./useAssignedItems";
import { useDashboardData } from "./useDashboardData";
import type { DashboardFilters, DashboardItem } from "../types/dashboard.types";

export interface CategoryList {
    /**
     * The rows to show: the list's own, or the previous sort's or page's while
     * it loads. `null` when there are none to show yet, or none that belong to
     * a list whose request failed.
     */
    rows: DashboardItem[] | null;
    /** `rows` are the answer for the current filters. */
    isCurrent: boolean;
    /** The first answer has neither come nor failed. */
    isPending: boolean;
    /** The last request failed. `rows` are then what was loaded before, if anything. */
    failed: boolean;
}

/**
 * One category list on screen, for the current filters (sort and page
 * included). `assigned` reads the items assigned to the user, or to
 * `filters.memberId`. An empty `category` reads nothing.
 */
export function useCategoryList(
    category: string,
    filters: DashboardFilters | null = null,
    { assigned = false }: { assigned?: boolean } = {},
): CategoryList {
    const { activeTenantId, getCachedData, getCategoryStatus } = useContext(DashboardDataContext);
    const source = `${category}::${assigned}`;
    const key = buildCacheKey(category, activeTenantId, filters, assigned ? "assigned" : undefined);

    // Starts from the cache when the list is already there (seeded by the
    // server, or loaded by an earlier page), so no loading state is shown first.
    const [shown, setShown] = useState<{ source: string; key: string; rows: DashboardItem[] } | null>(() => {
        const cached = category && !assigned ? getCachedData(category, filters) : null;
        return cached ? { source, key, rows: cached } : null;
    });
    // `null` means not loaded: what is on screen stays.
    const show = useCallback(
        (rows: DashboardItem[] | null) => {
            if (rows) setShown({ source, key, rows });
        },
        [source, key],
    );
    useDashboardData(assigned ? "" : category, show, false, null, filters);
    useAssignedItems(assigned ? category : "", show, filters);

    const failed = category !== "" && getCategoryStatus(key).phase === "error";
    const isCurrent = shown?.key === key;
    const rows = shown && (isCurrent || (!failed && shown.source === source)) ? shown.rows : null;
    return { rows, isCurrent, isPending: category !== "" && rows === null && !failed, failed };
}
