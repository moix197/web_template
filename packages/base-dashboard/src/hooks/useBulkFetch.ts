import { useCallback } from "react";
import { postCall } from "@moix197/base-ui";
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
export type BulkFetchRequest = {
    category: string;
    filters?: Record<string, any>;
    data?: Record<string, any>;
    parentCategory?: string;
    parentItemId?: string;
};

type BulkFetchResultEntry = {
    value: any[];
    allowed: boolean;
    error?: string;
};

type BulkFetchResponse = {
    result?: { results?: Record<string, BulkFetchResultEntry> };
    err?: any;
};

type UseBulkFetchParams = {
    activeTenantId: string | undefined;
    cacheManager: CacheManager;
    statusManager: CategoryStatusManager;
    inflightManager: InflightManager;
};

export type BulkFetchFn = (requests: BulkFetchRequest[]) => Promise<void>;

export function useBulkFetch(params: UseBulkFetchParams): BulkFetchFn {
    const { activeTenantId, cacheManager, statusManager, inflightManager } =
        params;

    return useCallback(
        async (requests: BulkFetchRequest[]) => {
            if (!activeTenantId || requests.length === 0) return;

            const payload = buildBulkPayload(requests, {
                activeTenantId,
                cacheManager,
                statusManager,
                inflightManager,
            });
            if (payload.toFetch.length === 0) return;

            const response = await issueBulkRequest(
                payload.toFetch,
                activeTenantId,
            );

            processBulkResults(response, payload.toFetch, {
                cacheManager,
                statusManager,
                inflightManager,
            });
        },
        [activeTenantId, cacheManager, statusManager, inflightManager],
    );
}

// Design note: `useBulkFetch` deliberately does NOT register per-category keys
// in the inflight map when the POST is in flight — a single shared POST would
// otherwise need N map entries pointing to the same promise. Consequence:
// a concurrent `getAllItems(category)` during a bulk call WILL fire a second
// `/api/getData` for that category. The race is bounded by the
// `inflightManager.isCurrentRequest` guard below — the later-returning
// response never writes to the cache if its reqId has been superseded.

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
    for (const req of requests) {
        const planned = planRequest(req, ctx);
        if (planned) toFetch.push(planned);
    }
    return { toFetch };
}

function planRequest(
    req: BulkFetchRequest,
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

    if (inflightManager.isInflight(cacheKey, scope)) return null;

    const reqId = String(inflightManager.nextRequestId(fetchCategory, scope));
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
    filters: Record<string, any> | null,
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

function processBulkResults(
    response: BulkFetchResponse,
    toFetch: PlannedRequest[],
    ctx: {
        cacheManager: CacheManager;
        statusManager: CategoryStatusManager;
        inflightManager: InflightManager;
    },
): void {
    if (response?.err) {
        const message = response.err?.message || String(response.err);
        for (const p of toFetch) {
            ctx.statusManager.dispatch(p.cacheKey, {
                type: "FETCH_ERROR",
                reqId: p.reqId,
                error: message,
            });
        }
        return;
    }

    const results = response?.result?.results ?? {};
    for (const p of toFetch) {
        const entry = results[p.original.category];
        if (!entry || entry.error) {
            ctx.statusManager.dispatch(p.cacheKey, {
                type: "FETCH_ERROR",
                reqId: p.reqId,
                error: entry?.error ?? "No result for category",
            });
            continue;
        }
        // Drop the write if a newer request for this category has started
        // since our bulk call began — protects against a stale bulk
        // overwriting a fresher single-category result.
        if (
            !ctx.inflightManager.isCurrentRequest(
                p.fetchCategory,
                Number(p.reqId),
                p.scope,
            )
        ) {
            ctx.statusManager.dispatch(p.cacheKey, {
                type: "FETCH_ERROR",
                reqId: p.reqId,
                error: "superseded",
            });
            continue;
        }
        writeResultToCache(p, entry.value ?? [], ctx.cacheManager);
        ctx.statusManager.dispatch(p.cacheKey, {
            type: "FETCH_SUCCESS",
            reqId: p.reqId,
        });
    }
}

function writeResultToCache(
    planned: PlannedRequest,
    value: any[],
    cacheManager: CacheManager,
): void {
    if (planned.scope === "system") {
        cacheManager.setSystemCategoryData(planned.fetchCategory, value);
        return;
    }
    if (planned.hasFilters) {
        cacheManager.setFilteredData(planned.cacheKey, value);
        return;
    }
    cacheManager.setCategoryData(planned.fetchCategory, value);
}
