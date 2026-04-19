import { useCallback, useMemo } from "react";
import { createContext } from "react";
import type {
    DashboardContextValue,
    DashboardProps,
} from "../types/dashboard.types";
import { useCacheManager } from "../hooks/useCacheManager";
import { useInflightManager } from "../hooks/useInflightManager";
import { useCategoryStatus } from "../hooks/useCategoryStatus";
import { useScopeManager } from "../hooks/useScopeManager";
import { useBulkFetch } from "../hooks/useBulkFetch";
import { useDataFetcher } from "../hooks/useDataFetcher";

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
//   isLoading: boolean;                       // derived from statusManager.isAnyLoading() since Phase 4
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
//   getCategoryStatus: (key: string) => CategoryStatus;   // Phase 4 — additive
//   bulkFetch: (requests: Array<{                         // Phase 7 — additive
//     category: string;
//     filters?: Record<string, any>;
//     data?: Record<string, any>;
//     parentCategory?: string;
//     parentItemId?: string;
//   }>) => Promise<void>;
// }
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
    const cacheManager = useCacheManager(config.categories, activeTenantId);
    const inflightManager = useInflightManager();
    const statusManager = useCategoryStatus();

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

    const ctxValue = useMemo<DashboardContextValue>(
        () => ({
            ...cacheManager.dataByCategory,
            system: { ...cacheManager.systemDataByCategory },
            config: cacheManager.configObject,
            isLoading,
            cacheVersion: cacheManager.cacheVersion,
            activeUserTenant,
            getAllItems,
            getSystemItems,
            getAssignedItems,
            getCachedData: cacheManager.getCachedData,
            updateFrontData: cacheManager.updateFrontData,
            attachItemToFrontData: cacheManager.attachItemToFrontData,
            removeItemFromFrontData: cacheManager.removeItemFromFrontData,
            clearCategoryCache,
            getCategoryStatus: statusManager.getStatus,
            bulkFetch,
        }),
        [
            cacheManager.dataByCategory,
            cacheManager.systemDataByCategory,
            cacheManager.configObject,
            cacheManager.cacheVersion,
            cacheManager.getCachedData,
            cacheManager.updateFrontData,
            cacheManager.attachItemToFrontData,
            cacheManager.removeItemFromFrontData,
            isLoading,
            activeUserTenant,
            getAllItems,
            getSystemItems,
            getAssignedItems,
            clearCategoryCache,
            statusManager.getStatus,
            bulkFetch,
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
