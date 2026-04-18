import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { createContext } from "react";
import { getCall } from "@moix197/base-ui";
import { hasActiveFilters } from "@moix197/helpers";
import type {
    DashboardContextValue,
    DashboardProps,
    FetchResult,
    ParentContext,
} from "../types/dashboard.types";
import { useCacheManager } from "../hooks/useCacheManager";
import { useInflightManager } from "../hooks/useInflightManager";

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
    const [activeUserTenant, setActiveUserTenant] = useState<any>(null);

    const cacheManager = useCacheManager(config.categories, activeTenantId);
    const inflightManager = useInflightManager();

    const {
        dataByCategory,
        systemDataByCategory,
        cacheVersion,
        configObject,
        dataByCategoryRef,
        buildCacheKey,
        setCategoryData,
        setSystemCategoryData,
        setFilteredData,
        getFilteredData,
        hasFilteredData,
        getCachedData,
        updateFrontData,
        attachItemToFrontData,
        removeItemFromFrontData,
        clearCategoryCache: clearCategoryCacheBase,
        resetOnScopeChange,
    } = cacheManager;

    const activeUserTenantFetchedRef = useRef<string | null>(null);

    const preserveKey = useMemo(
        () => [...preserveCategories].sort().join("|"),
        [preserveCategories],
    );

    const categoryNames = useMemo(
        () => config.categories.map((c) => c.name),
        [config],
    );
    const catKey = useMemo(() => categoryNames.join("|"), [categoryNames]);

    // Scope-change cleanup. Phase 5 moves this into `useScopeManager` and
    // adds `inflightManager.clearInflight()` + status reset wiring.
    useEffect(() => {
        if (!scopeKey) return;
        resetOnScopeChange(preserveCategories);
        setActiveUserTenant(null);
        activeUserTenantFetchedRef.current = null;
        setIsLoading(false);
    }, [scopeKey, catKey, preserveKey, resetOnScopeChange]);

    const getSystemItems = useCallback(
        async (
            category: string,
            filters?: any,
        ): Promise<FetchResult<any[]> | undefined> => {
            if (!category) return;

            if (Array.isArray(systemDataByCategory[category])) {
                return {
                    data: systemDataByCategory[category],
                    metadata: { allowed: true },
                };
            }

            const key = `system.${category}`;
            return inflightManager.deduplicateOrRun(
                key,
                async () => {
                    const requestId = inflightManager.nextRequestId(
                        category,
                        "system",
                    );
                    const response = await getCall("/api/global/data", {
                        category,
                        filters: filters ? JSON.stringify(filters) : undefined,
                    });

                    if (
                        !inflightManager.isCurrentRequest(
                            category,
                            requestId,
                            "system",
                        )
                    ) {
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
                    return { data: result, metadata: { allowed: true } };
                },
                "system",
            );
        },
        [systemDataByCategory, setSystemCategoryData, inflightManager],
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

            const mergedFilters = {
                ...(data && typeof data === "object" ? data : {}),
                ...filters,
            };

            if (category.startsWith("system.")) {
                const systemCategory = category.substring(7);
                return await getSystemItems(systemCategory, mergedFilters);
            }

            // Kept for parity with pre-extraction imports; Phase 8 will
            // decide whether to thread it through the main-vs-filtered
            // cache routing (changes cache semantics for sort-only queries).
            void hasActiveFilters(mergedFilters);

            const hasAnyParams = Object.keys(mergedFilters).length > 0;
            const key = buildCacheKey(category, mergedFilters);

            if (hasAnyParams && hasFilteredData(key)) {
                return {
                    data: getFilteredData(key),
                    metadata: { allowed: true },
                };
            }

            const cached = Array.isArray(dataByCategoryRef.current?.[category])
                ? dataByCategoryRef.current[category]
                : null;
            if (cached && !hasAnyParams) {
                return { data: cached, metadata: { allowed: true } };
            }

            return inflightManager.deduplicateOrRun(key, async () => {
                const currentReqId = inflightManager.nextRequestId(category);
                setIsLoading(true);
                try {
                    const requestParams: any = {
                        category,
                        activeTenantId: activeTenantId ? activeTenantId : null,
                    };
                    if (parentContext?.parentCategory) {
                        requestParams.parentCategory =
                            parentContext.parentCategory;
                    }
                    if (parentContext?.parentItemId) {
                        requestParams.parentItemId = parentContext.parentItemId;
                    }
                    if (Object.keys(mergedFilters).length > 0)
                        requestParams.filters = JSON.stringify(mergedFilters);

                    const response = await getCall(
                        "/api/getData",
                        requestParams,
                    );

                    if (!inflightManager.isCurrentRequest(category, currentReqId)) {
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

                    if (!hasAnyParams) {
                        setCategoryData(category, result);
                    } else {
                        setFilteredData(key, result);
                    }

                    return { data: result, metadata: { allowed } };
                } finally {
                    setIsLoading(false);
                }
            });
        },
        [
            activeTenantId,
            preserveCategories,
            setCategoryData,
            setFilteredData,
            getFilteredData,
            hasFilteredData,
            buildCacheKey,
            dataByCategoryRef,
            inflightManager,
            getSystemItems,
        ],
    );

    const getAssignedItems = useCallback(
        async function getAssignedItems(
            category: string,
            filters: any = null,
        ): Promise<FetchResult<any[]> | undefined> {
            if (!category || !activeTenantId) return;

            const key = buildCacheKey(category, filters, "assigned");

            if (hasFilteredData(key)) {
                return {
                    data: getFilteredData(key),
                    metadata: { allowed: true },
                };
            }

            return inflightManager.deduplicateOrRun(key, async () => {
                const currentReqId = inflightManager.nextRequestId(category);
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

                    if (!inflightManager.isCurrentRequest(category, currentReqId)) {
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

                    setFilteredData(key, result);
                    return { data: result, metadata: { allowed } };
                } finally {
                    setIsLoading(false);
                }
            });
        },
        [
            activeTenantId,
            buildCacheKey,
            hasFilteredData,
            getFilteredData,
            setFilteredData,
            inflightManager,
        ],
    );

    // clearCategoryCache wraps the cache-manager variant to also clear the
    // inflight entries for the keys that were evicted (preserves pre-
    // extraction behavior — immediate refetch after clear).
    const clearCategoryCache = useCallback(
        (category: string) => {
            const clearedKeys = clearCategoryCacheBase(category);
            for (const key of clearedKeys) {
                inflightManager.clearInflightKey(key);
            }
        },
        [clearCategoryCacheBase, inflightManager],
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

        const fetchKey = `${userId}::${activeTenantId}`;
        if (activeUserTenantFetchedRef.current === fetchKey) return;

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
