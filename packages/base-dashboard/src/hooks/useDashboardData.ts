"use client";

import { useContext, useEffect, useMemo } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { buildCacheKey } from "../utils/cacheKeys";
import { useReadRecoveries } from "./useCategoryStatus";
import {
    hasActiveFilters,
    readProperty,
    readPropertyStrict,
} from "@moix197/helpers";
import type { DashboardFilters } from "../types/dashboard.types";

/**
 * Picks one row of the category list instead of the whole list: a string
 * matches `_id` / `seqId`; a plain object matches its first key's value.
 * `false` / `null` deliver the list.
 */
export type DashboardItemSelector =
    | string
    | DashboardFilters
    | false
    | null
    | undefined;

function getNestedValue(obj: object, path: string): unknown {
    if (!path || path.indexOf(".") === -1) return readProperty(obj, path);
    return path
        .split(".")
        .reduce<unknown>((acc, key) => readProperty(acc, key), obj);
}

function isPlainObject(value: unknown): value is DashboardFilters {
    return Boolean(
        value &&
            typeof value === "object" &&
            value.constructor === Object,
    );
}

/** Does the row match the selector (see `DashboardItemSelector`)? */
function matchesSelector(
    item: unknown,
    selector: DashboardItemSelector,
): boolean | undefined {
    if (typeof selector == "string") {
        return (
            readProperty(item, "_id") === selector ||
            readProperty(item, "seqId") == selector
        );
    } else if (isPlainObject(selector)) {
        // An empty selector reads the property named "undefined", as indexing with undefined did.
        const key = String(Object.keys(selector)[0]);
        // Direct read semantics: a null/undefined row throws.
        return readPropertyStrict(item, key) == selector[key];
    }
    return undefined;
}

/**
 * Subscribes `setData` to a category's cached list (or one row of it, see
 * `individualItem`), fetching it when missing. A failed read delivers nothing
 * (see `useCategoryStatus`): what the caller had stays. Delivered values are server
 * JSON: `T` is the type the caller declares for them (typically inferred from
 * its state setter) and is not validated here.
 */
export function useDashboardData<T = unknown>(
    category: string,
    setData: (value: T) => void,
    individualItem: DashboardItemSelector = null,
    individualFilter: DashboardFilters | null = null,
    filters: DashboardFilters | null = null,
) {
    const ctx = useContext(DashboardDataContext);
    if (!ctx) {
        throw new Error(
            "useDashboardData must be used within DashboardDataContainer",
        );
    }

    const { optimisticUpdate } = ctx;

    const mergedFilters = { ...individualFilter, ...filters };
    const recoveries = useReadRecoveries(
        buildCacheKey(category, ctx.activeTenantId, mergedFilters),
    );
    const hasFilters = hasActiveFilters(mergedFilters);
    const hasSorting = mergedFilters?._sort || mergedFilters?._order;

    // Only watch ctx[category] when NOT using filters or sorting
    // Use stable reference to prevent dependency array size changes
    const watchedCategoryData = useMemo(() => {
        return hasFilters || hasSorting ? null : ctx[category];
    }, [hasFilters, hasSorting, ctx, category]);

    useEffect(() => {
        if (typeof category !== "string" || !category) return;

        const slice = getNestedValue(ctx, category);

        // The one place cached JSON meets the caller's declared row type.
        const deliver = (value: unknown) => setData(value as T);

        const apply = (val: unknown) => {
            if (individualItem && Array.isArray(val)) {
                // If array is empty, data is still loading - don't set to null
                // This prevents false redirects before backend data arrives
                if (val.length === 0) {
                    return; // Keep current state (usually {})
                }

                const found: unknown =
                    val.find((item: unknown) =>
                        matchesSelector(item, individualItem),
                    ) ?? null;

                deliver(found);
            } else {
                deliver(val ?? null);
            }
        };

        if (
            slice !== undefined &&
            slice !== null &&
            !hasFilters &&
            !hasSorting &&
            !individualItem
        ) {
            apply(slice);
            return;
        }

        // Synchronous item-index hit. Bypasses the full-list fetch entirely
        // when the item has been indexed by a prior hover prefetch or list
        // fetch. Falls through to the async path on miss. Only applies when
        // `individualItem` is a non-empty string — object filters are
        // structurally different and continue to use the filter-slot cache
        // via the existing client-side find.
        if (
            typeof individualItem === "string" &&
            individualItem !== "" &&
            !hasFilters &&
            !hasSorting
        ) {
            const indexed = ctx.getItem(category, individualItem);
            if (indexed !== undefined) {
                deliver(indexed);
                return;
            }
        }

        let cancelled = false;

        (async () => {
            const data = await ctx.getAllItems(
                category,
                individualFilter,
                mergedFilters,
            );

            // A replaced read answers with old rows, or none: the run that replaced it delivers.
            if (cancelled) return;
            // Nothing to apply from a failed read
            if (data?.data !== undefined) {
                apply(data.data);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [
        category,
        ctx.getAllItems,
        ctx.getItem,
        individualItem,
        JSON.stringify(individualFilter),
        JSON.stringify(filters),
        watchedCategoryData, // Stable reference - always present, only changes when needed
        ctx.cacheVersion, // Watch for filtered cache invalidations
        recoveries,
    ]);

    return { optimisticUpdate };
}
