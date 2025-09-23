"use client";

import { useContext, useEffect, useRef } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";

function getNestedValue(obj: any, path: string) {
    if (!path || path.indexOf(".") === -1) return obj[path];
    return path.split(".").reduce((acc, key) => acc?.[key], obj);
}

export function useDashboardData(
    category: string,
    setData: (v: any) => void,
    individualItem: string | any | null = null,
    individualFilter: Record<string, any> | null = null,
    filters: Record<string, any> | null = null
) {
    const ctx = useContext(DashboardDataContext);
    if (!ctx) {
        throw new Error(
            "useDashboardData must be used within DashboardDataContainer"
        );
    }

    const reqIdRef = useRef(0);

    useEffect(() => {
        if (typeof category !== "string" || !category) return;

        const slice = getNestedValue(ctx, category);

        const apply = (val: any) => {
            if (individualItem && Array.isArray(val)) {
                const found =
                    val.find((item: any) => {
                        if (typeof individualItem == "string") {
                            return item?._id === individualItem;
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

        const hasFilters = Object.keys(filters || {})?.length > 0;

        if (slice !== undefined && slice !== null && !hasFilters) {
            apply(slice);
            return;
        }

        let cancelled = false;
        const currentReq = ++reqIdRef.current;

        (async () => {
            const fetched = await ctx.getAllItems(
                category,
                individualFilter,
                filters
            );
            if (cancelled) return;
            if (currentReq !== reqIdRef.current) return;
            apply(fetched);
        })();

        return () => {
            cancelled = true;
        };
    }, [
        category,
        ctx.getAllItems,
        individualItem,
        individualFilter,
        filters,
        ctx[category],
    ]);
}
