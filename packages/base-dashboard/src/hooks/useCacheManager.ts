import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mergeObjects } from "@moix197/base-ui";
import type {
    CacheKey,
    DashboardCategoryEntry,
} from "../types/dashboard.types";
import { buildCacheKey as buildCacheKeyPure } from "../utils/cacheKeys";

export type CacheManager = ReturnType<typeof useCacheManager>;

// Encapsulates every piece of cache state previously held directly on the
// provider: the main `dataByCategory` map, the system map, the filtered
// cache Map-of-Maps (keyed by `buildCacheKey`), and the cache-version
// counter used to force consumer re-renders on non-identity mutations.
//
// Behavior is identity-preserving with the pre-extraction provider:
// `setCategoryData` still updates `dataByCategoryRef` synchronously so
// reads inside the same tick see the latest value, and
// `updateFilteredCachesForItem` patches items found by `_id` without any
// filter-matching logic (matching existing behavior — not the aspirational
// insert/remove behavior).
export function useCacheManager(
    categories: DashboardCategoryEntry[],
    activeTenantId: string | undefined,
) {
    const [dataByCategory, setDataByCategory] = useState<Record<string, any>>(
        {},
    );
    const [systemDataByCategory, setSystemDataByCategory] = useState<
        Record<string, any>
    >({});
    const [cacheVersion, setCacheVersion] = useState(0);

    // Synchronous mirror of `dataByCategory` read by the fetcher before the
    // state update has committed. Writes happen inside `setCategoryData`.
    const dataByCategoryRef = useRef<Record<string, any>>({});

    // Keyed by `buildCacheKey(category, tenantId, filters, variant?)`. Stores
    // filtered/variant results. The main cache above stores only unfiltered
    // arrays.
    const filteredDataCacheRef = useRef<Map<string, any>>(new Map());

    const categoryNames = useMemo(
        () => categories.map((c) => c.name),
        [categories],
    );
    const catKey = useMemo(() => categoryNames.join("|"), [categoryNames]);

    // Seed / reshape `dataByCategory` when the categories list changes.
    useEffect(() => {
        setDataByCategory((prev) => {
            const prevKeys = Object.keys(prev);
            if (arraysHaveSameMembers(prevKeys, categoryNames)) return prev;
            const next: Record<string, any> = {};
            for (const name of categoryNames) next[name] = prev[name] ?? null;
            dataByCategoryRef.current = next;
            return next;
        });
    }, [catKey]);

    const configObject = useMemo(
        () =>
            categories.reduce((acc: Record<string, any>, cat) => {
                acc[cat.name] = cat.config;
                return acc;
            }, {}),
        [categories],
    );

    const buildCacheKey = useCallback(
        (
            category: string,
            filters: Record<string, unknown> | null | undefined,
            variant?: string,
        ): CacheKey => buildCacheKeyPure(category, activeTenantId, filters, variant),
        [activeTenantId],
    );

    const setCategoryData = useCallback((category: string, valueOrFn: any) => {
        setDataByCategory((prev) => {
            const currentValue = prev[category];
            const nextValue =
                typeof valueOrFn === "function"
                    ? valueOrFn(currentValue)
                    : valueOrFn;
            if (currentValue === nextValue) return prev;
            const newState = { ...prev, [category]: nextValue };
            dataByCategoryRef.current = newState;
            return newState;
        });
    }, []);

    const setSystemCategoryData = useCallback(
        (category: string, valueOrFn: any) => {
            setSystemDataByCategory((prev) => {
                const currentValue = prev[category];
                const nextValue =
                    typeof valueOrFn === "function"
                        ? valueOrFn(currentValue)
                        : valueOrFn;
                if (currentValue === nextValue) return prev;
                return { ...prev, [category]: nextValue };
            });
        },
        [],
    );

    const incrementCacheVersion = useCallback(() => {
        setCacheVersion((v) => v + 1);
    }, []);

    const setFilteredData = useCallback((key: CacheKey, value: any) => {
        filteredDataCacheRef.current.set(key, value);
    }, []);

    const getFilteredData = useCallback((key: CacheKey) => {
        return filteredDataCacheRef.current.get(key);
    }, []);

    const hasFilteredData = useCallback((key: CacheKey) => {
        return filteredDataCacheRef.current.has(key);
    }, []);

    // Reads from the synchronous ref mirror (updated inside `setCategoryData`
    // and the category-reshape effect). Reading from the ref instead of the
    // reactive `dataByCategory` state keeps this callback's identity stable
    // across cache writes — otherwise every `setCategoryData` would churn
    // `cacheManager` identity, which cascades into `ctx.bulkFetch` re-creation
    // and re-fires consumer `useEffect`s every time the cache mutates.
    const getCachedData = useCallback(
        (category: string, filter: any = null) => {
            const hasFilters = filter && Object.keys(filter).length > 0;
            if (!hasFilters) {
                return dataByCategoryRef.current[category] || null;
            }
            const key = buildCacheKeyPure(category, activeTenantId, filter);
            return filteredDataCacheRef.current.get(key) || null;
        },
        [activeTenantId],
    );

    const updateFilteredCachesForItem = useCallback(
        (category: string, id: string, data: any) => {
            const keysToUpdate = collectFilteredKeys(
                filteredDataCacheRef.current,
                category,
            );
            for (const key of keysToUpdate) {
                const cachedArray = filteredDataCacheRef.current.get(key);
                if (!Array.isArray(cachedArray)) continue;
                const idx = cachedArray.findIndex(
                    (item: any) => item._id == id,
                );
                if (idx === -1) continue;
                const updatedArray = [...cachedArray];
                updatedArray[idx] = mergeObjects(updatedArray[idx], data);
                filteredDataCacheRef.current.set(key, updatedArray);
            }
        },
        [],
    );

    const updateFrontData = useCallback(
        (category: string, id: string, data: any, isError: boolean) => {
            if (isError) return;
            updateFilteredCachesForItem(category, id, data);
            setCategoryData(category, (curr: any[] = []) => {
                const list = curr || [];
                const idx = list.findIndex((it: any) => it._id == id);
                if (idx === -1) return [...list];
                const next = list.slice();
                next[idx] = mergeObjects(next[idx], data);
                return next;
            });
            incrementCacheVersion();
        },
        [setCategoryData, updateFilteredCachesForItem, incrementCacheVersion],
    );

    const attachItemToFrontData = useCallback(
        (category: string, id: string, data: any, isError: boolean) => {
            if (isError) return;
            const keysToDelete = collectFilteredKeys(
                filteredDataCacheRef.current,
                category,
            );
            for (const key of keysToDelete) {
                filteredDataCacheRef.current.delete(key);
            }
            setCategoryData(category, (curr: any[] = []) => [
                { ...data, _id: id },
                ...(curr || []),
            ]);
            incrementCacheVersion();
        },
        [setCategoryData, incrementCacheVersion],
    );

    const removeItemFromFrontData = useCallback(
        (category: string, id: string, isError: boolean) => {
            if (isError) return;
            const keysToUpdate = collectFilteredKeys(
                filteredDataCacheRef.current,
                category,
            );
            for (const key of keysToUpdate) {
                const cachedArray = filteredDataCacheRef.current.get(key);
                if (!Array.isArray(cachedArray)) continue;
                const filtered = cachedArray.filter(
                    (item: any) => item._id !== id,
                );
                if (filtered.length !== cachedArray.length) {
                    filteredDataCacheRef.current.set(key, filtered);
                }
            }
            setCategoryData(category, (curr: any[] = []) => {
                const list = curr || [];
                return list.filter((item: any) => item._id !== id);
            });
            incrementCacheVersion();
        },
        [setCategoryData, incrementCacheVersion],
    );

    // Returns the filtered-cache keys that were removed. The caller (provider)
    // uses this list to clear matching in-flight entries via the inflight
    // manager — preserving the pre-extraction behavior of clearing both
    // caches together.
    const clearCategoryCache = useCallback(
        (category: string): string[] => {
            const keysToDelete = collectFilteredKeys(
                filteredDataCacheRef.current,
                category,
            );
            for (const key of keysToDelete) {
                filteredDataCacheRef.current.delete(key);
            }
            setCategoryData(category, null);
            incrementCacheVersion();
            return keysToDelete;
        },
        [setCategoryData, incrementCacheVersion],
    );

    // Scope-change cleanup — used today by the provider's scope effect and
    // in Phase 5 will be driven by `useScopeManager`. Atomically clears the
    // filtered cache and resets non-preserved categories in a single
    // state update to preserve batching semantics.
    const resetOnScopeChange = useCallback(
        (preserved: readonly string[]) => {
            filteredDataCacheRef.current.clear();
            const preserveSet = new Set(preserved);
            setDataByCategory((prev) => {
                let changed = false;
                const next: Record<string, any> = {};
                for (const name of categoryNames) {
                    const keep = preserveSet.has(name);
                    const desired = keep ? (prev[name] ?? null) : null;
                    if (prev[name] !== desired) changed = true;
                    next[name] = desired;
                }
                if (!changed) return prev;
                dataByCategoryRef.current = next;
                return next;
            });
        },
        [categoryNames],
    );

    // Stable identity — only changes when the reactive state fields actually
    // change. Without this, every render produces a fresh manager object and
    // every `useCallback([...cacheManager])` downstream (notably `bulkFetch`)
    // churns, re-firing consumer effects on every render.
    return useMemo(
        () => ({
            // State (reactive)
            dataByCategory,
            systemDataByCategory,
            cacheVersion,
            configObject,
            // Synchronous ref (used by fetchers to read latest inside same tick)
            dataByCategoryRef,
            // Key building
            buildCacheKey,
            // Cache primitives
            setCategoryData,
            setSystemCategoryData,
            incrementCacheVersion,
            setFilteredData,
            getFilteredData,
            hasFilteredData,
            getCachedData,
            // Mutation helpers (consumed by context value)
            updateFrontData,
            attachItemToFrontData,
            removeItemFromFrontData,
            clearCategoryCache,
            updateFilteredCachesForItem,
            // Scope-change cleanup
            resetOnScopeChange,
        }),
        [
            dataByCategory,
            systemDataByCategory,
            cacheVersion,
            configObject,
            buildCacheKey,
            setCategoryData,
            setSystemCategoryData,
            incrementCacheVersion,
            setFilteredData,
            getFilteredData,
            hasFilteredData,
            getCachedData,
            updateFrontData,
            attachItemToFrontData,
            removeItemFromFrontData,
            clearCategoryCache,
            updateFilteredCachesForItem,
            resetOnScopeChange,
        ],
    );
}

function collectFilteredKeys(
    cache: Map<string, any>,
    category: string,
): string[] {
    const prefix = `${category}::`;
    const out: string[] = [];
    cache.forEach((_, key) => {
        if (key.startsWith(prefix)) out.push(key);
    });
    return out;
}

function arraysHaveSameMembers(a: string[], b: string[]) {
    if (a.length !== b.length) return false;
    const sa = new Set(a);
    for (const x of b) if (!sa.has(x)) return false;
    return true;
}
