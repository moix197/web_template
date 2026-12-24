import type { ReactNode } from "react";
import type {
    ClientCategoryConfig,
    DataRecord,
    ResolvedConfigTexts,
} from "@moix197/helpers";
import type { CategoryStatus } from "./status.types";

// Cache keys are deterministic strings produced by `buildCacheKey` (Phase 3).
// Aliased for self-documentation in fetcher and cache-manager signatures.
export type CacheKey = string;

/**
 * A cached category row: a config-driven record whose fields depend on the
 * category config. Values stay `unknown` until a consumer narrows them,
 * except `_id`: rows arrive as JSON, so it is the serialized ObjectId string
 * (absent on records not saved yet).
 */
export type DashboardItem = DataRecord & { _id?: string };

/**
 * Query values merged into a fetch (`data` + `filters` of `getAllItems`,
 * `bulkFetch` request filters). Values are serialized with `JSON.stringify`.
 */
export type DashboardFilters = Readonly<Record<string, unknown>>;

/**
 * A category cache slot: the rows of the last list read (`result.value`,
 * see `readListValue`), or `null` when not fetched / cleared.
 */
export type CachedCategoryValue = DashboardItem[] | null;

/**
 * A `userTenants` row as the list endpoints send it: the stored membership
 * (`UserTenantRecord` in `@moix197/auth`, not a dependency of this package)
 * with its ids serialized to strings.
 */
export type UserTenantRow = DashboardItem & {
    _id: string;
    userId: string;
    tenantId: string;
    role: string;
    status?: string;
    display?: { name?: string; email?: string; phone?: string };
};

/**
 * A category config as the dashboard context exposes it: the role-filtered
 * client config (`ClientCategoryConfig`) after the app's
 * `resolveConfigLocales` pass, so every `ConfigText` is a plain string.
 */
export type ResolvedClientCategoryConfig = ResolvedConfigTexts<ClientCategoryConfig>;

/** Category name -> `ResolvedClientCategoryConfig` (the context's `config`). */
export type ResolvedClientConfigMap = Readonly<
    Partial<Record<string, ResolvedClientCategoryConfig>>
>;

// Standard shape returned by every fetcher in the context. The `metadata.allowed`
// flag is set from the backend's permission resolution. A read that failed, or
// that a newer one replaced, resolves with `undefined`: no rows are known, which
// is not the same as an empty list.
export type FetchResult<T = DashboardItem[]> = {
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

// Shape of a single category entry in `DashboardConfig.categories`: the
// role-filtered client config the server sent for the category
// (`ClientCategoryConfig` by contract). It is server JSON forwarded by
// `@moix197/workspaces`, which types it `unknown`; the provider reads the
// fields it needs one by one (`getDataSourceUrl`, `useOptimisticUpdate`).
export type DashboardCategoryEntry = {
    name: string;
    config: unknown;
};

/** Category name -> its client config as received (see `DashboardCategoryEntry`). */
export type ReceivedCategoryConfigs = Readonly<Record<string, unknown>>;

export type DashboardConfig = {
    categories: DashboardCategoryEntry[];
};

export type DashboardProps = {
    children: ReactNode;
    config: DashboardConfig;
    scopeKey?: string;
    preserveCategories?: readonly string[];
    activeTenantId?: string;
    /** The active tenant record (server JSON; read for `timezone`). */
    activeTenant?: unknown;
    userId?: string;
    /** Receives the `tenants` cache slot once it is loaded (server JSON). */
    onTenantsReady?: (tenants: unknown, scopeKey?: string) => void;
    preloadSystemCategories?: readonly string[];
};

/** `getAllItems`: list read for a tenant category (or `system.<name>`). */
export type GetAllItemsFn = (
    category: string,
    data?: DashboardFilters | null,
    filters?: DashboardFilters | null,
    parentContext?: ParentContext,
) => Promise<FetchResult | undefined>;

/** `getSystemItems` / `getAssignedItems`: list reads with optional filters. */
export type GetFilteredItemsFn = (
    category: string,
    filters?: DashboardFilters | null,
) => Promise<FetchResult | undefined>;

/** Cache write for one item (`data` is merged into / becomes the cached row). */
export type FrontDataWriteFn = (
    category: string,
    id: string,
    data: DashboardItem,
    isError: boolean,
) => void;

/** One category request of a `bulkFetch` call. */
export type BulkFetchRequest = {
    category: string;
    filters?: DashboardFilters;
    data?: DashboardFilters;
    parentCategory?: string;
    parentItemId?: string;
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
    /** Asks again for the lists on screen whose last request failed. */
    retryFailedLists: () => void;
    /** `system.*` data (plans, merchantAccounts, ...) keyed by category, as fetched. */
    system: Partial<Record<string, CachedCategoryValue>>;
    config: ResolvedClientConfigMap;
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
    // The caller's `userTenants` row for the active tenant, or `null`.
    activeUserTenant: UserTenantRow | null;
    // resolved active tenant record (carries timezone, language)
    activeTenant: unknown;
    getAllItems: GetAllItemsFn;
    getSystemItems: GetFilteredItemsFn;
    getAssignedItems: GetFilteredItemsFn;
    getCachedData: (
        category: string,
        filter?: DashboardFilters | null,
    ) => CachedCategoryValue;
    // Synchronous item-identity-aware read. Returns the item previously
    // indexed under `(activeTenantId, category)` by `_id` or `seqId`, or
    // `undefined` on miss. Populated by hover prefetches, list fetches, and
    // bulk fetches; consumed by `useDashboardData` to bypass full-list
    // refetches on detail-page mount.
    getItem: (category: string, identifier: string) => DashboardItem | undefined;
    updateFrontData: FrontDataWriteFn;
    attachItemToFrontData: FrontDataWriteFn;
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
    bulkFetch: (requests: BulkFetchRequest[]) => Promise<void>;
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
