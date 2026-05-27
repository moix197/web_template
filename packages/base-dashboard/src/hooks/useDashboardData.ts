"use client";

import { useContext, useEffect, useRef, useMemo } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { hasActiveFilters } from "@moix197/helpers";

function getNestedValue(obj: any, path: string) {
    if (!path || path.indexOf(".") === -1) return obj[path];
    return path.split(".").reduce((acc, key) => acc?.[key], obj);
}

export function useDashboardData(
    category: string,
    setData: (v: any) => void,
    individualItem: string | any | null = null,
    individualFilter: Record<string, any> | null = null,
    filters: Record<string, any> | null = null,
) {
    const ctx = useContext(DashboardDataContext);
    if (!ctx) {
        throw new Error(
            "useDashboardData must be used within DashboardDataContainer",
        );
    }

    const { optimisticUpdate } = ctx;

    const reqIdRef = useRef(0);
    const lastCategoryRef = useRef<string>("");

    const mergedFilters = { ...individualFilter, ...filters };
    const hasFilters = hasActiveFilters(mergedFilters);
    const hasSorting = mergedFilters?._sort || mergedFilters?._order;

    // Only watch ctx[category] when NOT using filters or sorting
    // Use stable reference to prevent dependency array size changes
    const watchedCategoryData = useMemo(() => {
        return hasFilters || hasSorting ? null : ctx[category];
    }, [hasFilters, hasSorting, ctx, category]);

    useEffect(() => {
        if (typeof category !== "string" || !category) return;

        // Reset request ID when category changes to prevent race conditions
        if (lastCategoryRef.current !== category) {
            reqIdRef.current = 0;
            lastCategoryRef.current = category;
        }

        const slice = getNestedValue(ctx, category);

        const apply = (val: any) => {
            if (individualItem && Array.isArray(val)) {
                // If array is empty, data is still loading - don't set to null
                // This prevents false redirects before backend data arrives
                if (val.length === 0) {
                    return; // Keep current state (usually {})
                }

                const found =
                    val.find((item: any) => {
                        if (typeof individualItem == "string") {
                            return (
                                item?._id === individualItem ||
                                item?.seqId == individualItem
                            );
                        } else if (isObject(individualItem)) {
                            return (
                                item[Object.keys(individualItem)[0]] ==
                                individualItem[Object.keys(individualItem)[0]]
                            );
                        }
                    }) ?? null;

                setData(found);
            } else {
                setData(val ?? null);
            }
        };

        function isObject(objValue: any) {
            return (
                objValue &&
                typeof objValue === "object" &&
                objValue.constructor === Object
            );
        }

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
                setData(indexed);
                return;
            }
        }

        let cancelled = false;
        const currentReq = ++reqIdRef.current;

        (async () => {
            const data = await ctx.getAllItems(
                category,
                individualFilter,
                mergedFilters,
            );

            //if (cancelled) return;
            //if (currentReq !== reqIdRef.current) return;
            // Only apply if we got actual data (not undefined from inflight request)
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
    ]);

    return { optimisticUpdate };
}
