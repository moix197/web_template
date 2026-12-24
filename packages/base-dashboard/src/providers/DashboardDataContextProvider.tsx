import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import type {
    DashboardContextValue,
    DashboardProps,
    ResolvedClientConfigMap,
} from "../types/dashboard.types";
import { readProperty } from "@moix197/helpers";
import { DashboardDataContext } from "./dashboardDataContext";
import { DashboardSeedContext, findSeededUserTenant, seededListsFor } from "./dashboardSeed";
import { buildCacheKey } from "../utils/cacheKeys";
import { useCacheManager } from "../hooks/useCacheManager";
import { useInflightManager } from "../hooks/useInflightManager";
import { useCategoryStatusManager } from "../hooks/useCategoryStatus";
import { useScopeManager } from "../hooks/useScopeManager";
import { useBulkFetch } from "../hooks/useBulkFetch";
import { useDataFetcher } from "../hooks/useDataFetcher";
import { useOptimisticUpdate } from "../hooks/useOptimisticUpdate";

// The context value's type is `DashboardContextValue` (types/dashboard.types.ts).
// The DashboardDataContext object itself is defined in ./dashboardDataContext
// (leaf module with no provider-composition imports) so consumer hooks can
// import it without creating an import cycle back into this file. It is
// re-exported below to keep the existing `from "./DashboardDataContextProvider"`
// import paths working unchanged.

const DEFAULT_PRESERVE = Object.freeze(["users", "tenants"]);
const DEFAULT_SYSTEM_PRELOAD = Object.freeze(["plans", "merchantAccounts"]);

function DashboardDataContainer({
    children,
    config,
    scopeKey,
    activeTenantId,
    activeTenant = null,
    userId,
    preserveCategories = DEFAULT_PRESERVE,
    onTenantsReady,
    preloadSystemCategories = DEFAULT_SYSTEM_PRELOAD,
}: DashboardProps) {
    // Initial state only: once mounted, the cache lives on its own.
    const seed = useContext(DashboardSeedContext);
    const [seededLists] = useState(() => seededListsFor(seed, userId, activeTenantId));

    const cacheManager = useCacheManager(config.categories, activeTenantId, seededLists);
    const inflightManager = useInflightManager();
    const statusManager = useCategoryStatusManager(
        seededLists.map(({ category, filters }) =>
            buildCacheKey(category, activeTenantId, filters),
        ),
    );

    const categoryNames = useMemo(
        () => config.categories.map((c) => c.name),
        [config],
    );

    const activeSlug = readProperty(activeTenant, "slug");
    const { activeUserTenant } = useScopeManager({
        scopeKey,
        activeTenantId,
        activeTenantSlug: typeof activeSlug === "string" ? activeSlug : undefined,
        userId,
        categoryNames,
        preserveCategories,
        cacheManager,
        statusManager,
        inflightManager,
        onTenantsReady,
        initialUserTenant: findSeededUserTenant(seededLists, userId),
    });

    const { getAllItems, getSystemItems, getAssignedItems } = useDataFetcher({
        activeTenantId,
        preserveCategories,
        preloadSystemCategories,
        cacheManager,
        inflightManager,
        statusManager,
    });

    const bulkFetch = useBulkFetch({
        activeTenantId,
        cacheManager,
        statusManager,
        inflightManager,
    });

    const { optimisticUpdate, cancelPendingTimers } = useOptimisticUpdate({
        getItem: cacheManager.getItem,
        updateFrontData: cacheManager.updateFrontData,
        config: cacheManager.configObject,
    });

    // Cancel pending optimistic-update debounce timers on unmount
    useEffect(() => () => cancelPendingTimers(), [cancelPendingTimers]);

    // Wraps cache-manager's clearCategoryCache to also abandon the category's
    // requests under way: a re-issued fetch must not dedup against them, and
    // their older rows must not fill the cache again.
    const { clearCategoryCache: clearCategoryCacheBase } = cacheManager;
    const { supersedeCategory } = inflightManager;
    const { dispatch: dispatchStatus } = statusManager;
    const clearCategoryCache = useCallback(
        (category: string) => {
            clearCategoryCacheBase(category);
            for (const key of supersedeCategory(category)) {
                dispatchStatus(key, { type: "INVALIDATE" });
            }
        },
        [clearCategoryCacheBase, supersedeCategory, dispatchStatus],
    );

    // `isLoading` must be derived as a boolean primitive *before* the
    // `useMemo` below — passing `statusManager.isAnyLoading` as a function
    // ref in the dep array would pin the memo (identity never changes) and
    // the context value would not recompute when loading flips. The
    // setVersion bump inside `dispatch` forces the parent re-render that
    // triggers this recompute.
    const isLoading = statusManager.isAnyLoading();
    // Same reason: consumers must also hear of a failure while other requests are under way.
    const failureVersion = statusManager.failureVersion();

    // Normalize the optional prop to `null` so the context value's
    // `activeTenantId` is always a defined field (string | null). Consumer
    // hooks (useCategoryStatus, useWidgetData) read this to build cache keys
    // consistently with the fetcher's own `buildCacheKey(...)` calls.
    const activeTenantIdNormalized = activeTenantId ?? null;

    const ctxValue = useMemo<DashboardContextValue>(
        () => ({
            ...cacheManager.dataByCategory,
            system: { ...cacheManager.systemDataByCategory },
            // The one place the received configs meet their declared type:
            // the app hands the provider role-filtered, locale-resolved
            // client configs (server JSON, see `DashboardCategoryEntry`);
            // they are not validated here.
            config: cacheManager.configObject as ResolvedClientConfigMap,
            isLoading,
            cacheVersion: cacheManager.cacheVersion,
            // Every list on screen reads again; only the failed ones aren't in the cache.
            retryFailedLists: cacheManager.incrementCacheVersion,
            activeTenantId: activeTenantIdNormalized,
            activeUserTenant,
            activeTenant,
            getAllItems,
            getSystemItems,
            getAssignedItems,
            getCachedData: cacheManager.getCachedData,
            getItem: cacheManager.getItem,
            updateFrontData: cacheManager.updateFrontData,
            attachItemToFrontData: cacheManager.attachItemToFrontData,
            removeItemFromFrontData: cacheManager.removeItemFromFrontData,
            clearCategoryCache,
            getCategoryStatus: statusManager.getStatus,
            bulkFetch,
            optimisticUpdate,
        }),
        [
            cacheManager.dataByCategory,
            cacheManager.systemDataByCategory,
            cacheManager.configObject,
            cacheManager.cacheVersion,
            cacheManager.incrementCacheVersion,
            failureVersion,
            cacheManager.getCachedData,
            cacheManager.getItem,
            cacheManager.updateFrontData,
            cacheManager.attachItemToFrontData,
            cacheManager.removeItemFromFrontData,
            isLoading,
            activeTenantIdNormalized,
            activeUserTenant,
            activeTenant,
            getAllItems,
            getSystemItems,
            getAssignedItems,
            clearCategoryCache,
            statusManager.getStatus,
            bulkFetch,
            optimisticUpdate,
        ],
    );

    return (
        <DashboardDataContext.Provider value={ctxValue}>
            {children}
        </DashboardDataContext.Provider>
    );
}

export { DashboardDataContext, DashboardDataContainer };
export { DashboardSeedContext } from "./dashboardSeed";
export type { DashboardSeed, SeededList } from "./dashboardSeed";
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
