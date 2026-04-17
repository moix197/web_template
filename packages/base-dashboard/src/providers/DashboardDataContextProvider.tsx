import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { createContext } from "react";
import { getCall, mergeObjects } from "@moix197/base-ui";
import { hasActiveFilters } from "@moix197/helpers";
import type {
    DashboardContextValue,
    DashboardProps,
    FetchResult,
    ParentContext,
} from "../types/dashboard.types";

// ---------------------------------------------------------------------------
// CONTEXT_SHAPE_SNAPSHOT (Phase 1 anchor — DO NOT remove until Phase 9)
// Captured: 2026-04-17. Source of truth for the context value consumed by ~55
// usages across apps/ and packages/. Every phase of the dashboard-context
// refactor MUST preserve this exact shape. Diff this block on every phase
// boundary; any consumer-visible change without explicit sign-off is a bug.
//
// DashboardDataContext value = {
//   [category: string]: any;                  // dynamic spread of dataByCategory
//   system: Record<string, any>;              // system.* data (plans, merchantAccounts, ...)
//   config: Record<string, any>;              // { [categoryName]: categoryConfig }
//   isLoading: boolean;                       // single global flag (Phase 4 swaps derivation)
//   cacheVersion: number;                     // bumped to force re-render on cache mutation
//   activeUserTenant: any | null;             // resolved from userId + activeTenantId
//   getAllItems: (
//     category: string,
//     data?: any,
//     filters?: any,
//     parentContext?: { parentCategory?: string; parentItemId?: string }
//   ) => Promise<{ data: any[]; metadata: { allowed: boolean } } | undefined>;
//   getSystemItems: (category: string, filters?: any) => Promise<any>;
//   getAssignedItems: (category: string, filters?: any) => Promise<any>;
//   getCachedData: (category: string, filter?: any) => any;
//   updateFrontData: (category: string, id: string, data: any, isError: boolean) => void;
//   attachItemToFrontData: (category: string, id: string, data: any, isError: boolean) => void;
//   removeItemFromFrontData: (category: string, id: string, isError: boolean) => void;
//   clearCategoryCache: (category: string) => void;
// }
//
// Additive keys introduced by later phases (still backward compatible):
//   Phase 4 — getCategoryStatus: (key: string) => CategoryStatus
//   Phase 7 — bulkFetch: (requests: Array<{ category: string; filters?: any }>) => Promise<void>
// ---------------------------------------------------------------------------
// The default value is asserted non-null to preserve the pre-Phase-2
// consumer ergonomics (the previous `createContext<any>(null)` typed the
// context as `any`, so no consumer null-checks the value). Runtime
// behavior is unchanged — the value is `null` until a provider mounts;
// `useDashboardData` already throws when the value is missing.
const DashboardDataContext = createContext<DashboardContextValue>(
    null as unknown as DashboardContextValue,
);

const DEFAULT_PRESERVE = Object.freeze(["users", "tenants"]);
const DEFAULT_SYSTEM_PRELOAD = Object.freeze(["plans", "merchantAccounts"]);

function arraysHaveSameMembers(a: string[], b: string[]) {
    if (a.length !== b.length) return false;
    const sa = new Set(a);
    for (const x of b) if (!sa.has(x)) return false;
    return true;
}

function DashboardDataContainer({
    children,
    config,
    scopeKey,
    activeTenantId,
    userId,
    preserveCategories = DEFAULT_PRESERVE,
    onTenantsReady,
    preloadSystemCategories = DEFAULT_SYSTEM_PRELOAD,
}: DashboardProps) {
    const [isLoading, setIsLoading] = useState(false);
    const [dataByCategory, setDataByCategory] = useState<Record<string, any>>(
        {},
    );
    const [systemDataByCategory, setSystemDataByCategory] = useState<
        Record<string, any>
    >({});
    const [cacheVersion, setCacheVersion] = useState(0);
    const [activeUserTenant, setActiveUserTenant] = useState<any>(null);

    // Map stores Promise for inflight requests - duplicate calls return same Promise
    const inflightRef = useRef<Map<string, Promise<any>>>(new Map());
    const inflightSystemRef = useRef<Map<string, Promise<any>>>(new Map());
    const activeUserTenantFetchedRef = useRef<string | null>(null);

    const dataByCategoryRef = useRef<Record<string, any>>({});
    /*useEffect(() => {
        dataByCategoryRef.current = dataByCategory;
    }, [dataByCategory]);*/

    // Cache for filtered data results
    const filteredDataCacheRef = useRef<Map<string, any>>(new Map());

    const categoryNames = useMemo(
        () => config.categories.map((c) => c.name),
        [config],
    );

    const catKey = useMemo(() => categoryNames.join("|"), [categoryNames]);
    const preserveKey = useMemo(
        () => [...preserveCategories].sort().join("|"),
        [preserveCategories],
    );

    useEffect(() => {
        setDataByCategory((prev) => {
            const prevKeys = Object.keys(prev);
            if (arraysHaveSameMembers(prevKeys, categoryNames)) {
                return prev;
            }
            const next: Record<string, any> = {};
            for (const name of categoryNames) next[name] = prev[name] ?? null;
            return next;
        });
    }, [catKey]);

    useEffect(() => {
        if (!scopeKey) return;
        const preserveSet = new Set(preserveCategories);

        // Clear filtered cache when scope changes
        filteredDataCacheRef.current.clear();

        // Clear activeUserTenant when tenant switches
        setActiveUserTenant(null);
        activeUserTenantFetchedRef.current = null;

        setDataByCategory((prev) => {
            let changed = false;
            const next: Record<string, any> = {};
            for (const name of categoryNames) {
                const keep = preserveSet.has(name);
                const desired = keep ? (prev[name] ?? null) : null;
                if (prev[name] !== desired) changed = true;
                next[name] = desired;
            }
            return changed ? next : prev;
        });
        setIsLoading(false);
    }, [scopeKey, catKey, preserveKey]);

    const setCategoryData = useCallback((category: string, valueOrFn: any) => {
        setDataByCategory((prev) => {
            const currentValue = prev[category];
            const nextValue =
                typeof valueOrFn === "function"
                    ? valueOrFn(currentValue)
                    : valueOrFn;
            if (currentValue === nextValue) return prev;

            const newState = { ...prev, [category]: nextValue };
            // Update ref synchronously before state update completes
            dataByCategoryRef.current = newState;

            return newState;
        });
    }, []);

    const incrementCacheVersion = useCallback(() => {
        setCacheVersion((v) => v + 1);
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

    const lastReqIdRef = useRef<Map<string, number>>(new Map());
    const lastSystemReqIdRef = useRef(0);

    const getSystemItems = useCallback(
        async (
            category: string,
            filters?: any,
        ): Promise<FetchResult<any[]> | undefined> => {
            if (!category) return;

            const key = `system.${category}`;

            // Check if data already exists
            if (Array.isArray(systemDataByCategory[category])) {
                return {
                    data: systemDataByCategory[category],
                    metadata: { allowed: true },
                };
            }

            // Return existing Promise if request is already inflight
            const existingPromise = inflightSystemRef.current.get(key);
            if (existingPromise) {
                return existingPromise;
            }

            // Create and store Promise for new request
            const requestPromise = (async () => {
                const requestId = ++lastSystemReqIdRef.current;

                try {
                    const response = await getCall("/api/global/data", {
                        category,
                        filters: filters ? JSON.stringify(filters) : undefined,
                    });

                    // Return empty if this request was superseded (race condition)
                    if (requestId !== lastSystemReqIdRef.current) {
                        return { data: [], metadata: { allowed: false } };
                    }

                    if (response?.err) {
                        console.error(
                            "Error fetching system data:",
                            response.err?.message || response.err,
                        );
                        return { data: [], metadata: { allowed: false } };
                    }

                    const result = response?.result?.value ?? [];
                    setSystemCategoryData(category, result);

                    // System items always allowed (no permission restrictions)
                    return { data: result, metadata: { allowed: true } };
                } finally {
                    inflightSystemRef.current.delete(key);
                }
            })();

            inflightSystemRef.current.set(key, requestPromise);
            return requestPromise;
        },
        [systemDataByCategory, setSystemCategoryData],
    );

    const getAllItems = useCallback(
        async function getAllItems(
            category: string,
            data: any = null,
            filters: any = null,
            parentContext?: ParentContext,
        ): Promise<FetchResult<any[]> | undefined> {
            if (
                !category ||
                (!preserveCategories.includes(category) && !activeTenantId)
            )
                return { data: [], metadata: { allowed: false } };

            // Merge individualFilter (data) with filters
            const mergedFilters = {
                ...(data && typeof data === "object" ? data : {}),
                ...filters,
            };

            // Detect system. prefix and route to getSystemItems
            if (category.startsWith("system.")) {
                const systemCategory = category.substring(7); // Remove "system."

                return await getSystemItems(systemCategory, mergedFilters);
            }

            const hasFilters = hasActiveFilters(mergedFilters);

            // Always include all params (filters + sorting) in cache key
            const filterKey =
                mergedFilters && Object.keys(mergedFilters).length > 0
                    ? JSON.stringify(mergedFilters)
                    : "none";

            const key = `${category}::${
                activeTenantId || "none"
            }::${filterKey}`;

            // Check if we have ANY params (filters or sorting)
            const hasAnyParams = Object.keys(mergedFilters).length > 0;

            // Check filtered data cache first (for ANY params, not just filters)
            if (hasAnyParams && filteredDataCacheRef.current.has(key)) {
                const cachedData = filteredDataCacheRef.current.get(key);
                return { data: cachedData, metadata: { allowed: true } };
            }

            // Check unfiltered data cache (ONLY if no params at all)
            const cached = Array.isArray(dataByCategoryRef.current?.[category])
                ? dataByCategoryRef.current[category]
                : null;

            if (cached && !hasAnyParams) {
                return { data: cached, metadata: { allowed: true } };
            }

            // Return existing Promise if request is already inflight
            // This ensures all callers get the same data when the request completes
            const existingPromise = inflightRef.current.get(key);
            if (existingPromise) {
                return existingPromise;
            }

            // Create and store Promise for new request
            const requestPromise = (async () => {
                const currentReqId =
                    (lastReqIdRef.current.get(category) || 0) + 1;
                lastReqIdRef.current.set(category, currentReqId);
                setIsLoading(true);

                try {
                    const requestParams: any = {
                        category,
                        activeTenantId: activeTenantId ? activeTenantId : null,
                    };

                    // Add parent context if provided (for array filtering)
                    if (parentContext?.parentCategory) {
                        requestParams.parentCategory =
                            parentContext.parentCategory;
                    }
                    if (parentContext?.parentItemId) {
                        requestParams.parentItemId = parentContext.parentItemId;
                    }

                    if (Object.keys(mergedFilters).length > 0)
                        requestParams.filters = JSON.stringify(mergedFilters);

                    const response = await getCall("/api/getData", requestParams);

                    // Return empty if this request was superseded by a newer one (race condition)
                    if (currentReqId !== lastReqIdRef.current.get(category)) {
                        return { data: [], metadata: { allowed: false } };
                    }

                    if (response?.err) {
                        console.error(
                            "Error fetching data:",
                            response.err?.message || response.err,
                        );
                        return { data: [], metadata: { allowed: false } };
                    }

                    const result = response?.result?.value ?? [];
                    const allowed = response?.result?.allowed ?? true;

                    // Cache based on whether we have ANY params (filters or sorting)
                    // IMPORTANT: Keep storing arrays in cache (no breaking change)
                    if (!hasAnyParams) {
                        setCategoryData(category, result);
                    } else {
                        // Cache filtered/sorted results
                        filteredDataCacheRef.current.set(key, result);
                    }

                    return { data: result, metadata: { allowed } };
                } finally {
                    setIsLoading(false);
                    inflightRef.current.delete(key);
                }
            })();

            inflightRef.current.set(key, requestPromise);
            return requestPromise;
        },
        [activeTenantId, preserveCategories, setCategoryData, getSystemItems],
    );

    const getAssignedItems = useCallback(
        async function getAssignedItems(
            category: string,
            filters: any = null,
        ): Promise<FetchResult<any[]> | undefined> {
            if (!category || !activeTenantId) return;

            // Always include all params (filters + sorting) in cache key
            const filterKey =
                filters && Object.keys(filters).length > 0
                    ? JSON.stringify(filters)
                    : "none";

            const key = `${category}::${activeTenantId}::assigned::${filterKey}`;

            // Check filtered cache first
            if (filteredDataCacheRef.current.has(key)) {
                const cachedData = filteredDataCacheRef.current.get(key);
                return { data: cachedData, metadata: { allowed: true } };
            }

            // Return existing Promise if request is already inflight
            const existingPromise = inflightRef.current.get(key);
            if (existingPromise) {
                return existingPromise;
            }

            // Create and store Promise for new request
            const requestPromise = (async () => {
                const currentReqId =
                    (lastReqIdRef.current.get(category) || 0) + 1;
                lastReqIdRef.current.set(category, currentReqId);
                setIsLoading(true);

                try {
                    const requestParams: any = {
                        category,
                        activeTenantId,
                    };
                    if (filters && Object.keys(filters).length > 0)
                        requestParams.filters = JSON.stringify(filters);

                    const response = await getCall(
                        "/api/getAssignedItems",
                        requestParams,
                    );

                    // Return empty if this request was superseded by a newer one (race condition)
                    if (currentReqId !== lastReqIdRef.current.get(category)) {
                        return { data: [], metadata: { allowed: false } };
                    }

                    if (response?.err) {
                        console.error(
                            "Error fetching assigned items:",
                            response.err,
                        );
                        return { data: [], metadata: { allowed: false } };
                    }

                    const result = response?.result?.value ?? [];
                    const allowed = response?.result?.allowed ?? true;

                    // Cache the result (uses same filtered cache system)
                    // IMPORTANT: Keep storing array in cache
                    filteredDataCacheRef.current.set(key, result);

                    return { data: result, metadata: { allowed } };
                } finally {
                    setIsLoading(false);
                    inflightRef.current.delete(key);
                }
            })();

            inflightRef.current.set(key, requestPromise);
            return requestPromise;
        },
        [activeTenantId],
    );

    const updateFilteredCachesForItem = useCallback(
        (category: string, id: string, data: any) => {
            console.log(
                `[Context] Updating filtered caches for ${category}:${id}`,
            );

            // Iterate through all filtered caches for this category
            const keysToUpdate: string[] = [];
            filteredDataCacheRef.current.forEach((cachedArray, key) => {
                if (key.startsWith(`${category}::`)) {
                    keysToUpdate.push(key);
                }
            });

            // Update the item in each relevant filtered cache
            keysToUpdate.forEach((key) => {
                const cachedArray = filteredDataCacheRef.current.get(key);
                if (!Array.isArray(cachedArray)) return;

                const idx = cachedArray.findIndex(
                    (item: any) => item._id == id,
                );
                if (idx !== -1) {
                    // Found the item in this filtered cache - update it
                    const updatedArray = [...cachedArray];
                    updatedArray[idx] = mergeObjects(updatedArray[idx], data);
                    filteredDataCacheRef.current.set(key, updatedArray);
                    console.log(
                        `[Context] Updated ${category} in filtered cache: ${key}`,
                    );
                }
            });
        },
        [],
    );

    const updateFrontData = useCallback(
        (category: string, id: string, data: any, isError: boolean) => {
            if (isError) return;

            console.log(`[Context] updateFrontData(${category}, ${id})`, data);

            // Update filtered caches instead of clearing them
            updateFilteredCachesForItem(category, id, data);

            // Update main category data
            setCategoryData(category, (curr: any[] = []) => {
                const list = curr || [];
                const idx = list.findIndex((it: any) => it._id == id);

                if (idx === -1) {
                    // Item not in main array - this is expected for single-item views
                    // Return new reference to trigger watchers (even though data unchanged)
                    return [...list];
                }

                const next = list.slice();
                next[idx] = mergeObjects(next[idx], data);
                console.log(`[Context] Updated ${category}[${idx}]`, next[idx]);
                return next;
            });

            // Trigger re-render for components watching version
            incrementCacheVersion();
        },
        [setCategoryData, updateFilteredCachesForItem, incrementCacheVersion],
    );

    const attachItemToFrontData = useCallback(
        (category: string, id: string, data: any, isError: boolean) => {
            if (isError) return;

            console.log(
                `[Context] attatchItemToFrontData(${category}, ${id})`,
                data,
            );

            // For new items, we need to clear filtered caches since we don't know which filters match
            const keysToDelete: string[] = [];
            filteredDataCacheRef.current.forEach((_, key) => {
                if (key.startsWith(`${category}::`)) {
                    keysToDelete.push(key);
                }
            });
            keysToDelete.forEach((key) =>
                filteredDataCacheRef.current.delete(key),
            );

            setCategoryData(category, (curr: any[] = []) => [
                { ...data, _id: id },
                ...(curr || []),
            ]);

            // Trigger re-render for components watching version
            incrementCacheVersion();
        },
        [setCategoryData, incrementCacheVersion],
    );

    const removeItemFromFrontData = useCallback(
        (category: string, id: string, isError: boolean) => {
            console.log("category removing", category);
            if (isError) return;
            console.log("filteredDataCacheRef", filteredDataCacheRef);

            console.log(`[Context] Removing ${category}:${id} from all caches`);

            // Remove from all filtered caches
            const keysToUpdate: string[] = [];

            filteredDataCacheRef.current.forEach((cachedArray, key) => {
                if (key.startsWith(`${category}::`)) {
                    keysToUpdate.push(key);
                }
            });

            keysToUpdate.forEach((key) => {
                const cachedArray = filteredDataCacheRef.current.get(key);
                if (!Array.isArray(cachedArray)) return;

                const filtered = cachedArray.filter(
                    (item: any) => item._id !== id,
                );
                if (filtered.length !== cachedArray.length) {
                    filteredDataCacheRef.current.set(key, filtered);
                    console.log(
                        `[Context] Removed ${category}:${id} from cache: ${key}`,
                    );
                }
            });

            // Remove from main category data
            setCategoryData(category, (curr: any[] = []) => {
                const list = curr || [];
                return list.filter((item: any) => item._id !== id);
            });

            // Trigger re-render for components watching version
            incrementCacheVersion();
        },
        [setCategoryData, incrementCacheVersion],
    );

    const clearCategoryCache = useCallback(
        (category: string) => {
            console.log(`[Context] Clearing cache for ${category}`);

            // Clear all filtered caches for this category
            const keysToDelete: string[] = [];
            filteredDataCacheRef.current.forEach((_, key) => {
                if (key.startsWith(`${category}::`)) {
                    keysToDelete.push(key);
                }
            });
            keysToDelete.forEach((key) => {
                filteredDataCacheRef.current.delete(key);
                // Clear inflight guard to allow immediate refetch
                inflightRef.current.delete(key);
            });

            // Clear main category cache
            setCategoryData(category, null);
            incrementCacheVersion();
        },
        [setCategoryData, incrementCacheVersion],
    );

    const emittedTenantsForKeyRef = useRef<string | null>(null);
    const tenantsData = dataByCategory?.tenants;

    useEffect(() => {
        if (!onTenantsReady || !scopeKey) return;
        if (tenantsData == null) return;
        if (emittedTenantsForKeyRef.current === scopeKey) return;
        onTenantsReady(tenantsData, scopeKey);
        emittedTenantsForKeyRef.current = scopeKey;
    }, [onTenantsReady, scopeKey, tenantsData]);

    useEffect(() => {
        if (!Array.isArray(preloadSystemCategories)) return;
        preloadSystemCategories.forEach((categoryName) => {
            getSystemItems(categoryName);
        });
    }, [preloadSystemCategories, getSystemItems]);

    // Fetch activeUserTenant when userId and activeTenantId are available
    useEffect(() => {
        if (!userId || !activeTenantId) {
            setActiveUserTenant(null);
            activeUserTenantFetchedRef.current = null;
            return;
        }

        // Create unique key for this user+tenant combo
        const fetchKey = `${userId}::${activeTenantId}`;

        // Skip if already fetched for this combo
        if (activeUserTenantFetchedRef.current === fetchKey) {
            return;
        }

        const fetchActiveUserTenant = async () => {
            try {
                const response = await getCall("/api/getData", {
                    category: "userTenants",
                    activeTenantId,
                    filters: JSON.stringify({
                        userId,
                        tenantId: activeTenantId,
                    }),
                });

                if (response?.err) {
                    console.error(
                        "Error fetching activeUserTenant:",
                        response.err,
                    );
                    setActiveUserTenant(null);
                    return;
                }

                const result = response?.result?.value;
                if (Array.isArray(result) && result.length > 0) {
                    setActiveUserTenant(result[0]);
                    // Mark as fetched ONLY on success
                    activeUserTenantFetchedRef.current = fetchKey;
                } else {
                    setActiveUserTenant(null);
                }
            } catch (error) {
                console.error("Failed to fetch activeUserTenant:", error);
                setActiveUserTenant(null);
            }
        };

        fetchActiveUserTenant();
    }, [userId, activeTenantId]);

    const configObject = useMemo(
        () =>
            config.categories.reduce((acc: Record<string, any>, cat) => {
                acc[cat.name] = cat.config;
                return acc;
            }, {}),
        [config],
    );

    const getCachedData = useCallback(
        (category: string, filter: any = null) => {
            const hasFilters = filter && Object.keys(filter).length > 0;

            // For unfiltered data, return from main cache
            if (!hasFilters) {
                return dataByCategory[category] || null;
            }

            // For filtered data, read from filtered cache
            const filterKey = JSON.stringify(filter);
            const key = `${category}::${
                activeTenantId || "none"
            }::${filterKey}`;
            return filteredDataCacheRef.current.get(key) || null;
        },
        [dataByCategory, activeTenantId],
    );

    const ctxValue = useMemo<DashboardContextValue>(() => {
        return {
            ...dataByCategory,
            system: { ...systemDataByCategory },
            config: configObject,
            isLoading,
            cacheVersion,
            activeUserTenant,
            getAllItems,
            getSystemItems,
            getAssignedItems,
            getCachedData,
            updateFrontData,
            attachItemToFrontData,
            removeItemFromFrontData,
            clearCategoryCache,
        };
    }, [
        dataByCategory,
        systemDataByCategory,
        configObject,
        isLoading,
        cacheVersion,
        activeUserTenant,
        getAllItems,
        getSystemItems,
        getAssignedItems,
        getCachedData,
        updateFrontData,
        attachItemToFrontData,
        removeItemFromFrontData,
        clearCategoryCache,
    ]);

    return (
        <DashboardDataContext.Provider value={ctxValue}>
            {children}
        </DashboardDataContext.Provider>
    );
}

export { DashboardDataContext, DashboardDataContainer };
export type {
    CacheKey,
    DashboardCategoryEntry,
    DashboardConfig,
    DashboardContextValue,
    DashboardProps,
    FetchResult,
    ParentContext,
} from "../types/dashboard.types";
export type { CategoryStatus, StatusAction } from "../types/status.types";
