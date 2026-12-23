"use client";

import { useState, useCallback, useContext, useEffect } from "react";
import { useDashboardData } from "./useDashboardData";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { buildCacheKey } from "../utils/cacheKeys";
import type { DashboardFilters, DashboardItem } from "../types/dashboard.types";

/** What `useDashboardData` delivers for a list read (the cached rows, or `null`). */
type WidgetDelivery = DashboardItem[] | DashboardItem | null | undefined;

export type WidgetState =
    | { status: "loading" }
    | { status: "loaded"; data: DashboardItem[] }
    | { status: "empty" }
    | { status: "error"; error: string };

function toWidgetState(items: DashboardItem[]): WidgetState {
    return items.length === 0 ? { status: "empty" } : { status: "loaded", data: items };
}

export function useWidgetData(
    category: string,
    filters?: DashboardFilters,
): WidgetState {
    const ctx = useContext(DashboardDataContext);
    // Starts from the cache when the list is already there (seeded by the
    // server, or loaded by an earlier page), so no skeleton is shown first.
    const [state, setState] = useState<WidgetState>(() => {
        const cached = ctx?.getCachedData?.(category, filters ?? null);
        return cached ? toWidgetState(cached) : { status: "loading" };
    });
    const getCategoryStatus = ctx?.getCategoryStatus;
    // Scope segment for the cache key — read from `ctx.activeTenantId` so
    // the key matches what the fetcher writes in `useCacheManager`. Using
    // `activeUserTenant.tenantId._id` would silently miss status updates
    // until after the `userTenants` fetch resolves (see Decision 1 in the
    // migrate-dashboard-consumers plan).
    const tenantId = ctx?.activeTenantId ?? null;

    const handleData = useCallback((data: WidgetDelivery) => {
        if (data === null || data === undefined) {
            // Only show loading if we don't already have data
            // Prevents flickering on websocket reconnections
            setState((prev) =>
                prev.status === "loaded" || prev.status === "empty"
                    ? prev
                    : { status: "loading" },
            );
            return;
        }
        const items = Array.isArray(data) ? data : [data];
        setState((prev) =>
            prev.status === "loaded" && prev.data === items ? prev : toWidgetState(items),
        );
    }, []);

    // Read per-category status during render so the effect below depends on a
    // primitive. handleData only fires on cached-data changes and would miss
    // a fetch that fails without writing the cache. A naive `useEffect` that
    // reads `getCategoryStatus` inside its body would also miss the error:
    // `getCategoryStatus` is a stable useCallback and neither `category`,
    // `filters`, nor `tenantId` change on a status dispatch, so the effect
    // would never re-run after mount. Rendering the status read lets the
    // widget re-render when the provider dispatches FETCH_ERROR (isLoading
    // flips → ctxValue recomputes → this component re-renders) and the
    // effect observes the new primitive. buildCacheKey already normalises
    // filter key-order, so rebuilding per render is cheap and stable.
    let errorMessage: string | null = null;
    if (getCategoryStatus) {
        const key = buildCacheKey(category, tenantId, filters ?? null);
        const status = getCategoryStatus(key);
        if (status.phase === "error") errorMessage = status.error;
    }

    useEffect(() => {
        if (errorMessage !== null) {
            setState({ status: "error", error: errorMessage });
        }
    }, [errorMessage]);

    useDashboardData<WidgetDelivery>(
        category,
        handleData,
        false,
        null,
        filters ?? null,
    );

    return state;
}
