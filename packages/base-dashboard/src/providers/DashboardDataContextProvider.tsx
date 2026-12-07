import { useCallback, useEffect, useMemo } from "react";
import type {
    DashboardContextValue,
    DashboardProps,
    ResolvedClientConfigMap,
} from "../types/dashboard.types";
import { DashboardDataContext } from "./dashboardDataContext";
import { useCacheManager } from "../hooks/useCacheManager";
import { useInflightManager } from "../hooks/useInflightManager";
import { useCategoryStatusManager } from "../hooks/useCategoryStatus";
import { useScopeManager } from "../hooks/useScopeManager";
import { useBulkFetch } from "../hooks/useBulkFetch";
import { useDataFetcher } from "../hooks/useDataFetcher";
import { useOptimisticUpdate } from "../hooks/useOptimisticUpdate";

// ---------------------------------------------------------------------------
// CONTEXT_SHAPE_SNAPSHOT (Phase 1 anchor — DO NOT remove until Phase 9)
// Captured: 2026-04-17. Source of truth for the context value consumed by ~55
// usages across apps/ and packages/. Every phase of the dashboard-context
// refactor MUST preserve this exact shape. Diff this block on every phase
// boundary; any consumer-visible change without explicit sign-off is a bug.
//
// DashboardDataContext value = {
//   readonly [category: string]: unknown;     // runtime spread of dataByCategory; typed as
//                                             // `unknown` (not `any`) so dynamic reads force
//                                             // narrowing and the overall type no longer
//                                             // structurally matches React's canary
//                                             // `ServerContextJSONValue` overload
//   system: Record<string, any>;              // system.* data (plans, merchantAccounts, ...)
//   config: Record<string, any>;              // { [categoryName]: categoryConfig }
//   isLoading: boolean;                       // derived from statusManager.isAnyLoading() since Phase 4
//   cacheVersion: number;                     // bumped to force re-render on cache mutation
//   activeTenantId: string | null;            // scope prop, normalized to null (Phase 2 amendment)
//   activeUserTenant: any | null;             // resolved from userId + activeTenantId
//   activeTenant: any | null;                 // resolved active tenant record (carries timezone, language)
//   getAllItems: (
//     category: string,
//     data?: any,
//     filters?: any,
//     parentContext?: { parentCategory?: string; parentItemId?: string }
//   ) => Promise<{ data: any[]; metadata: { allowed: boolean } } | undefined>;
//   getSystemItems: (category: string, filters?: any) => Promise<any>;
//   getAssignedItems: (category: string, filters?: any) => Promise<any>;
//   getCachedData: (category: string, filter?: any) => any;
//   getItem: (category: string, identifier: string) => any | undefined;
//   updateFrontData: (category: string, id: string, data: any, isError: boolean) => void;
//   attachItemToFrontData: (category: string, id: string, data: any, isError: boolean) => void;
//   removeItemFromFrontData: (category: string, id: string, isError: boolean) => void;
//   clearCategoryCache: (category: string) => void;
//   getCategoryStatus: (key: string) => CategoryStatus;   // Phase 4 — additive
//   bulkFetch: (requests: Array<{                         // Phase 7 — additive
//     category: string;
//     filters?: Record<string, any>;
//     data?: Record<string, any>;
//     parentCategory?: string;
//     parentItemId?: string;
//   }>) => Promise<void>;
//   optimisticUpdate: (                                    // Phase 3 (optimistic-updates plan) — additive
//     category: string,
//     id: string,
//     cachePatch: Record<string, unknown>,
//     apiBody: Record<string, unknown>,
//     apiUrl: string,
//   ) => void;
// }
// The `any`s above record the shape as captured. The runtime shape is
// unchanged; the current types (rows, filters, config map) live in
// `DashboardContextValue` (types/dashboard.types.ts).
// ---------------------------------------------------------------------------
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
    const cacheManager = useCacheManager(config.categories, activeTenantId);
    const inflightManager = useInflightManager();
    const statusManager = useCategoryStatusManager();

    const categoryNames = useMemo(
        () => config.categories.map((c) => c.name),
        [config],
    );

    const { activeUserTenant } = useScopeManager({
        scopeKey,
        activeTenantId,
        userId,
        categoryNames,
        preserveCategories,
        cacheManager,
        statusManager,
        inflightManager,
        onTenantsReady,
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

    // Wraps cache-manager's clearCategoryCache to also evict matching in-
    // flight entries, preserving the pre-extraction "immediate refetch after
    // clear" behavior (otherwise a re-issued fetch would dedup against the
    // stale in-flight promise).
    const { clearCategoryCache: clearCategoryCacheBase } = cacheManager;
    const { clearInflightKey } = inflightManager;
    const clearCategoryCache = useCallback(
        (category: string) => {
            const clearedKeys = clearCategoryCacheBase(category);
            for (const key of clearedKeys) {
                clearInflightKey(key);
            }
        },
        [clearCategoryCacheBase, clearInflightKey],
    );

    // `isLoading` must be derived as a boolean primitive *before* the
    // `useMemo` below — passing `statusManager.isAnyLoading` as a function
    // ref in the dep array would pin the memo (identity never changes) and
    // the context value would not recompute when loading flips. The
    // setVersion bump inside `dispatch` forces the parent re-render that
    // triggers this recompute.
    const isLoading = statusManager.isAnyLoading();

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
