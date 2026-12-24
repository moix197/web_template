"use client";

import { useContext, useEffect } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { buildCacheKey } from "../utils/cacheKeys";
import { useReadRecoveries } from "./useCategoryStatus";
import type { DashboardFilters, DashboardItem } from "../types/dashboard.types";

/**
 * Keeps `setData` supplied with the category's items assigned to the current
 * user, or to `filters.memberId`. An empty `category` reads nothing.
 * A failed read delivers nothing (see `useCategoryStatus`, variant `"assigned"`).
 * `setData` must keep its identity between renders; `filters` are compared by content.
 */
export function useAssignedItems(
    category: string,
    setData: (items: DashboardItem[]) => void,
    filters: DashboardFilters | null = null,
) {
    const { activeTenantId, getAssignedItems, cacheVersion } = useContext(DashboardDataContext);
    const filtersKey = JSON.stringify(filters);
    const recoveries = useReadRecoveries(buildCacheKey(category, activeTenantId, filters, "assigned"));

    useEffect(() => {
        if (!category) return;

        let cancelled = false;
        (async () => {
            const data = (await getAssignedItems(category, filters))?.data;
            // A replaced read answers with old rows, or none: the run that replaced it delivers.
            if (!cancelled && data) setData(data);
        })();
        return () => {
            cancelled = true;
        };
        // filters are tracked by content
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [category, getAssignedItems, cacheVersion, filtersKey, setData, recoveries]);
}
