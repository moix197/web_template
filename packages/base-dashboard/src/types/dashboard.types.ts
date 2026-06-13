import type { ReactNode } from "react";
import type { CategoryStatus } from "./status.types";

// Cache keys are deterministic strings produced by `buildCacheKey` (Phase 3).
// Aliased for self-documentation in fetcher and cache-manager signatures.
export type CacheKey = string;

// Standard shape returned by every fetcher in the context. The `metadata.allowed`
// flag is set from the backend's permission resolution.
export type FetchResult<T = unknown> = {
    data: T;
    metadata: { allowed: boolean };
};

// Optional parent-context for nested-array fetches handled by `getAllItems`.
export type ParentContext = {
    parentCategory?: string;
    parentItemId?: string;
};

// Per-action custom API endpoint overrides. Any key omitted falls back to the
// platform default route (e.g. `/api/getData` for `getAll`, `/api/create` for
// `create`). Values must start with `/api/` — the runtime guard in
// `useDataFetcher` rejects non-conforming URLs with a console.error.
export type DataSourceMap = {
    getAll?: string;
    create?: string;
    update?: string;
    delete?: string;
};

// Shape of a single category entry in `DashboardConfig.categories`.
// Kept as `any` for the per-category config payload to avoid tightening
// against ~36 consumer files in this phase. Phases 8/10 may narrow it.
export type DashboardCategoryEntry = {
    name: string;
    config: any;
};

export type DashboardConfig = {
    categories: DashboardCategoryEntry[];
};

export type DashboardProps = {
    children: ReactNode;
    config: DashboardConfig;
    scopeKey?: string;
    preserveCategories?: readonly string[];
    activeTenantId?: string;
    activeTenant?: any;
    userId?: string;
    onTenantsReady?: (tenants: any, scopeKey?: string) => void;
    preloadSystemCategories?: readonly string[];
};

// Snapshot of the value exposed by `DashboardDataContext.Provider`.
// Source of truth for ~55 consumer usages; matches the CONTEXT_SHAPE_SNAPSHOT
// comment in DashboardDataContextProvider.tsx. Phase 4 widened this with
// `getCategoryStatus`, Phase 7 added `bulkFetch` — additive-only changes at
// each phase boundary.
export type DashboardContextValue = {
    // Dynamic per-category cached arrays are spread into the context at
    // runtime by DashboardDataContextProvider — each category key holds the
    // loaded array (populated by `getAllItems` / `bulkFetch`) or `null` when
    // the category is not yet fetched / has been cleared.
    //
    // Typed as `unknown` rather than `any` so that (a) the overall
    // `DashboardContextValue` does not structurally match React's canary
    // `ServerContextJSONValue` union — which previously caused IDE
    // `useContext` overload resolution to mis-infer the context value,
    // surfacing ghost "Property X does not exist on type
    // 'ServerContextJSONValue'" diagnostics — and (b) dynamic reads
    // (`ctx[someCategory]`) return `unknown`, forcing explicit narrowing
    // (e.g. `Array.isArray(...)`) at the call site rather than silently
    // handing back `any`. Consumers that need a specific category's cached
    // data should prefer the typed `getCachedData(category)` method below.
    readonly [category: string]: unknown;
    system: Record<string, any>;
    config: Record<string, any>;
    isLoading: boolean;
    cacheVersion: number;
    // Scope identifier — the tenant prop passed to the provider, normalized
    // to `null` when unset. This is the tenant segment the fetcher uses when
    // building cache keys (see `useCacheManager.buildCacheKey`). Consumer
    // hooks that need to read status for a specific (category, filters) must
    // use this value, NOT `activeUserTenant.tenantId._id` — the latter is a
    // fetch result and is `null` until the `userTenants` fetch resolves,
    // which creates a circular dependency for any consumer watching
    // `userTenants` itself.
    activeTenantId: string | null;
    activeUserTenant: any | null;
    // resolved active tenant record (carries timezone, language)
    activeTenant: any | null;
    getAllItems: (
        category: string,
        data?: any,
        filters?: any,
        parentContext?: ParentContext,
    ) => Promise<FetchResult<any[]> | undefined>;
    getSystemItems: (
        category: string,
        filters?: any,
    ) => Promise<FetchResult<any[]> | undefined>;
    getAssignedItems: (
        category: string,
        filters?: any,
    ) => Promise<FetchResult<any[]> | undefined>;
    getCachedData: (category: string, filter?: any) => any;
    // Synchronous item-identity-aware read. Returns the item previously
    // indexed under `(activeTenantId, category)` by `_id` or `seqId`, or
    // `undefined` on miss. Populated by hover prefetches, list fetches, and
    // bulk fetches; consumed by `useDashboardData` to bypass full-list
    // refetches on detail-page mount.
    getItem: (category: string, identifier: string) => any | undefined;
    updateFrontData: (
        category: string,
        id: string,
        data: any,
        isError: boolean,
    ) => void;
    attachItemToFrontData: (
        category: string,
        id: string,
        data: any,
        isError: boolean,
    ) => void;
    removeItemFromFrontData: (
        category: string,
        id: string,
        isError: boolean,
    ) => void;
    clearCategoryCache: (category: string) => void;
    // Additive in Phase 4. Returns the per-category fetch lifecycle state
    // for a cache key (see `buildCacheKey` in @hooks/useCacheManager).
    // Unknown keys return `{ phase: "idle" }`.
    getCategoryStatus: (key: string) => CategoryStatus;
    // Additive in Phase 7. Fires a single POST to /api/getBulkData for any
    // requested categories that are neither cached nor already in-flight.
    // Status transitions, cache writes, and dedup keys match the single-
    // category path so a subsequent getAllItems() call sees the populated
    // cache.
    bulkFetch: (
        requests: Array<{
            category: string;
            filters?: Record<string, any>;
            data?: Record<string, any>;
            parentCategory?: string;
            parentItemId?: string;
        }>,
    ) => Promise<void>;
    // Additive in Phase 3 (config-driven-optimistic-updates plan). Applies a
    // patch to the cache immediately with `_isPending: true`, debounces the
    // API call, and on success clears `_isPending` / on error reverts to the
    // snapshot and fires an error notification.
    optimisticUpdate: (
        category: string,
        id: string,
        cachePatch: Record<string, unknown>,
        apiBody: Record<string, unknown>,
        apiUrl: string,
    ) => void;
};
