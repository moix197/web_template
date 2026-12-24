import { useCallback, useRef } from "react";
import { postCall } from "@moix197/base-ui";
import type {
    BulkFetchRequest,
    DashboardFilters,
    DashboardItem,
    FetchResult,
} from "../types/dashboard.types";
import { readProperty } from "@moix197/helpers";
import {
    readResponseError,
    readResponseResult,
    readRows,
} from "../utils/apiResponse";
import type { CacheManager } from "./useCacheManager";
import type { CategoryStatusManager } from "./useCategoryStatus";
import type { InflightManager, InflightScope } from "./useInflightManager";

// Cache-aware, dedup-aware bulk fetcher. Fires a single POST to
// `/api/getBulkData` for any categories that are neither cached nor already
// in-flight. Status transitions and cache writes use the same primitives
// as `useDataFetcher` so a subsequent single-category fetch sees the
// populated cache and does not re-hit the network.
//
// Scope notes:
// - `system.*` requests are forwarded under their original key so the caller
//   can refer to them by the same name they used in the bulk payload. The
//   backend strips the `system.` prefix before routing; the cached value
//   lives on `cacheManager.systemDataByCategory` so downstream consumers see
//   it the same way `getSystemItems` would populate it.

// NOTE: `useBulkFetch` does NOT support the assigned-variant fetch path. Cache
// keys here always resolve to the main/filtered slot (see `planRequest`); the
// `::assigned::` slot used by `getAssignedItems` is unreachable from bulk.
// Callers needing assigned data must call `getAssignedItems` directly.
export type { BulkFetchRequest };

/**
 * `/api/getBulkData` response (server JSON, read with `readProperty`):
 * `{ err, result: { results: { [category]: { value, allowed, error? } } } }`.
 */
type BulkFetchResponse = unknown;

type UseBulkFetchParams = {
    activeTenantId: string | undefined;
    cacheManager: CacheManager;
    statusManager: CategoryStatusManager;
    inflightManager: InflightManager;
};

export type BulkFetchFn = (requests: BulkFetchRequest[]) => Promise<void>;

// Invariant: every surviving planned request is registered in `inflightManager`
// via `deduplicateOrRun` under the same cache key `useDataFetcher.getAllItems`
// (or `getSystemItems`) would use. One master POST is fired (more only for several filters of one category); each per-planned
// inflight-map entry is a promise view over that single master promise that
// resolves with the per-category `FetchResult` after applying its slice. A
// concurrent sibling `getAllItems(category)` for the same key therefore dedups
// against the bulk's in-flight entry instead of firing its own GET.
//
// Identity stability: the returned `bulkFetch` callback identity is stable
// against cache mutations — it only churns when `activeTenantId` changes.
// `cacheManager`, `statusManager`, and `inflightManager` are read from refs at
// call time (latest-refs pattern) rather than captured in the `useCallback`
// closure, so a cache write (which legitimately changes `cacheManager`'s
// identity via its internal `useMemo` deps) does not re-create `bulkFetch` and
// does not re-fire consumer `useEffect([ctx.bulkFetch])` deps. Stale-closure
// risk is zero: refs are read at the top of the async body before any `await`,
// and the three managers are only ever consumed inside that body — never at
// closure-capture time.
export function useBulkFetch(params: UseBulkFetchParams): BulkFetchFn {
    const { activeTenantId, cacheManager, statusManager, inflightManager } =
        params;

    // Direct-in-body ref updates — React permits mutating a ref during render
    // as a synchronous snapshot. This runs on every render, before effects,
    // so `.current` always reflects the latest manager identity by the time
    // any caller invokes `bulkFetch`. Matches the latest-refs precedent used
    // in `useScopeManager`.
    const cacheManagerRef = useRef(cacheManager);
    cacheManagerRef.current = cacheManager;
    const statusManagerRef = useRef(statusManager);
    statusManagerRef.current = statusManager;
    const inflightManagerRef = useRef(inflightManager);
    inflightManagerRef.current = inflightManager;

    return useCallback(
        async (requests: BulkFetchRequest[]) => {
            const cacheManager = cacheManagerRef.current;
            const statusManager = statusManagerRef.current;
            const inflightManager = inflightManagerRef.current;

            if (!activeTenantId || requests.length === 0) return;

            const payload = buildBulkPayload(requests, {
                activeTenantId,
                cacheManager,
                statusManager,
                inflightManager,
            });
            if (payload.toFetch.length === 0) return;

            const registered = splitByCategory(payload.toFetch).flatMap((batch) => {
                const masterPromise = issueBulkRequest(batch, activeTenantId);
                return batch.map((planned) =>
                    inflightManager.deduplicateOrRun(
                        planned.cacheKey,
                        () =>
                            processPlannedRequest(planned, masterPromise, {
                                cacheManager,
                                statusManager,
                                inflightManager,
                            }),
                        planned.scope,
                    ),
                );
            });

            await Promise.all(registered);
        },
        [activeTenantId],
    );
}

type PlannedRequest = {
    original: BulkFetchRequest;
    scope: InflightScope;
    cacheKey: string;
    fetchCategory: string;
    reqId: string;
    hasFilters: boolean;
};

function buildBulkPayload(
    requests: BulkFetchRequest[],
    ctx: {
        activeTenantId: string;
        cacheManager: CacheManager;
        statusManager: CategoryStatusManager;
        inflightManager: InflightManager;
    },
): { toFetch: PlannedRequest[] } {
    const toFetch: PlannedRequest[] = [];
    const plannedKeys = new Set<string>();
    for (const req of requests) {
        const planned = planRequest(req, plannedKeys, ctx);
        if (!planned) continue;
        plannedKeys.add(planned.cacheKey);
        toFetch.push(planned);
    }
    return { toFetch };
}

/**
 * The bulk answer has one entry per category, so requests for the same
 * category (other filters) go out in separate calls.
 */
function splitByCategory(toFetch: PlannedRequest[]): PlannedRequest[][] {
    const batches: PlannedRequest[][] = [];
    for (const planned of toFetch) {
        const { category } = planned.original;
        const batch = batches.find((b) => b.every((p) => p.original.category !== category));
        if (batch) batch.push(planned);
        else batches.push([planned]);
    }
    return batches;
}

function planRequest(
    req: BulkFetchRequest,
    plannedKeys: ReadonlySet<string>,
    ctx: {
        cacheManager: CacheManager;
        statusManager: CategoryStatusManager;
        inflightManager: InflightManager;
    },
): PlannedRequest | null {
    const { cacheManager, statusManager, inflightManager } = ctx;
    const isSystem = req.category.startsWith("system.");
    const fetchCategory = isSystem ? req.category.slice(7) : req.category;
    const scope: InflightScope = isSystem ? "system" : "regular";
    const filters = req.filters ?? null;
    const hasFilters = !!filters && Object.keys(filters).length > 0;

    if (isCached(isSystem, fetchCategory, filters, cacheManager)) return null;

    const cacheKey = isSystem
        ? `system.${fetchCategory}`
        : cacheManager.buildCacheKey(fetchCategory, filters);

    if (plannedKeys.has(cacheKey) || inflightManager.isInflight(cacheKey, scope)) return null;

    const reqId = String(inflightManager.nextRequestId(cacheKey, scope));
    statusManager.dispatch(cacheKey, { type: "FETCH_START", reqId });

    return {
        original: req,
        scope,
        cacheKey,
        fetchCategory,
        reqId,
        hasFilters,
    };
}

// System entries live in `systemDataByCategory`, not `dataByCategory`, so the
// standard `getCachedData` (which reads the tenant-scoped map) would never hit
// for them. Branch on scope to hit the correct cache.
function isCached(
    isSystem: boolean,
    fetchCategory: string,
    filters: DashboardFilters | null,
    cacheManager: CacheManager,
): boolean {
    if (isSystem) {
        const cached = cacheManager.systemDataByCategory[fetchCategory];
        return Array.isArray(cached);
    }
    const cached = cacheManager.getCachedData(fetchCategory, filters);
    return Array.isArray(cached);
}

// `filters` and `data` are JSON-stringified here and re-parsed inside
// `fetchCategoryData` on the backend. Intentional symmetry with
// `/api/getData`'s URLSearchParams contract — keeps `fetchers.ts` a single
// code path for both the single-fetch and bulk-fetch entry points.
async function issueBulkRequest(
    toFetch: PlannedRequest[],
    activeTenantId: string,
): Promise<BulkFetchResponse> {
    return postCall("/api/getBulkData", {
        activeTenantId,
        requests: toFetch.map((p) => ({
            category: p.original.category,
            filters: p.original.filters
                ? JSON.stringify(p.original.filters)
                : undefined,
            data: p.original.data ? JSON.stringify(p.original.data) : undefined,
            parentCategory: p.original.parentCategory,
            parentItemId: p.original.parentItemId,
        })),
    });
}

// Runs once per planned request; all N instances share a single master POST
// promise. Handles: master rejection (network failure), top-level response
// `err`, per-entry error, supersede (scope change mid-flight bumped the
// reqId). On any failure path, dispatches `FETCH_ERROR` and returns an empty
// `FetchResult` so siblings awaiting this inflight entry receive the same
// shape as `runGetAllFetch` would return on error.
async function processPlannedRequest(
    planned: PlannedRequest,
    masterPromise: Promise<BulkFetchResponse>,
    ctx: {
        cacheManager: CacheManager;
        statusManager: CategoryStatusManager;
        inflightManager: InflightManager;
    },
): Promise<FetchResult> {
    let response: BulkFetchResponse;
    try {
        response = await masterPromise;
    } catch (error) {
        const message =
            error instanceof Error ? error.message : String(error);
        ctx.statusManager.dispatch(planned.cacheKey, {
            type: "FETCH_ERROR",
            reqId: planned.reqId,
            error: message,
        });
        return { data: [], metadata: { allowed: false } };
    }

    const message = readResponseError(response);
    if (message !== null) {
        ctx.statusManager.dispatch(planned.cacheKey, {
            type: "FETCH_ERROR",
            reqId: planned.reqId,
            error: message,
        });
        return { data: [], metadata: { allowed: false } };
    }

    const entry = readProperty(
        readProperty(readResponseResult(response), "results"),
        planned.original.category,
    );
    const entryError = readProperty(entry, "error");
    if (!entry || entryError) {
        ctx.statusManager.dispatch(planned.cacheKey, {
            type: "FETCH_ERROR",
            reqId: planned.reqId,
            error: entryError ? String(entryError) : "No result for category",
        });
        return { data: [], metadata: { allowed: false } };
    }

    // Defense-in-depth against a scope change (or any external force) that
    // abandoned the request: `useScopeManager` clears the inflight map and the
    // current request ids on tenant switch.
    if (
        !ctx.inflightManager.isCurrentRequest(
            planned.cacheKey,
            Number(planned.reqId),
            planned.scope,
        )
    ) {
        ctx.statusManager.dispatch(planned.cacheKey, {
            type: "FETCH_ERROR",
            reqId: planned.reqId,
            error: "superseded",
        });
        return { data: [], metadata: { allowed: false } };
    }

    // A denied parent-scoped entry (e.g. tasks -> comments) is not an empty
    // success: caching it would show an empty related list until refetch.
    // Leave the slot uncached so the detail page's scoped fetch runs. Unscoped
    // denials stay cached: the role simply lacks the grant.
    const allowed = readProperty(entry, "allowed");
    if (allowed === false && isParentScoped(planned.original)) {
        ctx.statusManager.dispatch(planned.cacheKey, { type: "INVALIDATE" });
        return { data: [], metadata: { allowed: false } };
    }

    const value = readRows(entry);
    writeResultToCache(planned, value, ctx.cacheManager);
    if (planned.scope === "regular") indexItems(planned, value, ctx);
    ctx.statusManager.dispatch(planned.cacheKey, {
        type: "FETCH_SUCCESS",
        reqId: planned.reqId,
    });
    return { data: value, metadata: { allowed: !!allowed } };
}

function isParentScoped(req: BulkFetchRequest): boolean {
    return !!req.parentCategory || !!req.parentItemId;
}

function writeResultToCache(
    planned: PlannedRequest,
    value: DashboardItem[],
    cacheManager: CacheManager,
): void {
    if (planned.scope === "system") {
        // System data is not indexed — no tenant scoping, no identity-based navigation.
        cacheManager.setSystemCategoryData(planned.fetchCategory, value);
        return;
    }
    if (planned.hasFilters) {
        cacheManager.setFilteredData(planned.cacheKey, value);
    } else {
        cacheManager.setCategoryData(planned.fetchCategory, value);
    }
}

/** The item index is shared by all lists of the category: newest rows win. */
function indexItems(
    planned: PlannedRequest,
    value: DashboardItem[],
    ctx: { cacheManager: CacheManager; inflightManager: InflightManager },
): void {
    const isNewest = ctx.inflightManager.markAnswered(
        planned.fetchCategory,
        Number(planned.reqId),
    );
    if (isNewest && Array.isArray(value)) {
        ctx.cacheManager.putItems(planned.fetchCategory, value);
    }
}
