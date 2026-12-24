import { useCallback, useEffect, useRef } from "react";
import { getCall } from "@moix197/base-ui";
import { readProperty } from "@moix197/helpers";
import type {
    CacheKey,
    DashboardFilters,
    DashboardItem,
    DataSourceMap,
    FetchResult,
    GetAllItemsFn,
    GetFilteredItemsFn,
    ParentContext,
    ReceivedCategoryConfigs,
} from "../types/dashboard.types";
import {
    readListAllowed,
    readListValue,
    readResponseError,
} from "../utils/apiResponse";
import type { CacheManager, CategoryCache } from "./useCacheManager";
import type { InflightManager } from "./useInflightManager";
import type { CategoryStatusManager } from "./useCategoryStatus";

export type UseDataFetcherParams = {
    activeTenantId: string | undefined;
    preserveCategories: readonly string[];
    preloadSystemCategories: readonly string[] | undefined;
    cacheManager: CacheManager;
    inflightManager: InflightManager;
    statusManager: CategoryStatusManager;
};

export type UseDataFetcherResult = {
    getAllItems: GetAllItemsFn;
    getSystemItems: GetFilteredItemsFn;
    getAssignedItems: GetFilteredItemsFn;
};

/** Merged `data` + `filters` of a list read. */
type QueryFilters = Record<string, unknown>;

/** Query-string params of a `getCall` read (serialized by `URLSearchParams`). */
type GetCallParams = Record<string, string | null | undefined>;

// Owns the three data fetchers (`getAllItems`, `getSystemItems`,
// `getAssignedItems`) plus the preload-system-categories effect.
//
// Double-guard pattern: Guard 1 lives in `useCategoryStatus` — its reducer
// silently drops stale `FETCH_SUCCESS`/`FETCH_ERROR` when the action's reqId
// does not match the current loading reqId (covers the INVALIDATE race).
// Guard 2 is the explicit `inflightManager.isCurrentRequest` check applied
// here before every cache write and `FETCH_SUCCESS` dispatch (covers the
// scope-change race where the cache would otherwise receive old-scope data
// moments after the scope has switched).
export function useDataFetcher(
    params: UseDataFetcherParams,
): UseDataFetcherResult {
    const {
        activeTenantId,
        preserveCategories,
        preloadSystemCategories,
        cacheManager,
        inflightManager,
        statusManager,
    } = params;

    const {
        systemDataByCategory,
        dataByCategoryRef,
        buildCacheKey,
        setCategoryData,
        setSystemCategoryData,
        setFilteredData,
        getFilteredData,
        hasFilteredData,
        putItems,
        configObject,
    } = cacheManager;

    const configObjectRef = useRef(configObject);
    configObjectRef.current = configObject;

    const {
        deduplicateOrRun,
        nextRequestId,
        isCurrentRequest,
        markAnswered,
    } = inflightManager;

    const { dispatch } = statusManager;

    const getSystemItems = useCallback(
        async (
            category: string,
            filters?: DashboardFilters | null,
        ): Promise<FetchResult | undefined> => {
            if (!category) return;
            const cached = systemDataByCategory[category];
            if (Array.isArray(cached)) {
                return { data: cached, metadata: { allowed: true } };
            }
            const key = `system.${category}`;
            return deduplicateOrRun(
                key,
                () =>
                    fetchSystemCategory(category, filters, {
                        setSystemCategoryData,
                        nextRequestId,
                        isCurrentRequest,
                        dispatch,
                    }),
                "system",
            );
        },
        [
            systemDataByCategory,
            setSystemCategoryData,
            deduplicateOrRun,
            nextRequestId,
            isCurrentRequest,
            dispatch,
        ],
    );

    const getAllItems = useCallback(
        async (
            category: string,
            data: DashboardFilters | null = null,
            filters: DashboardFilters | null = null,
            parentContext?: ParentContext,
        ): Promise<FetchResult | undefined> => {
            if (
                !category ||
                (!preserveCategories.includes(category) && !activeTenantId)
            ) {
                return { data: [], metadata: { allowed: false } };
            }
            const mergedFilters = mergeDataAndFilters(data, filters);
            if (category.startsWith("system.")) {
                return getSystemItems(category.slice(7), mergedFilters);
            }
            const hasAnyParams = Object.keys(mergedFilters).length > 0;
            const key = buildCacheKey(category, mergedFilters);
            const cached = readGetAllCache(category, key, hasAnyParams, {
                dataByCategoryRef,
                hasFilteredData,
                getFilteredData,
            });
            if (cached) return cached;
            const dataSourceUrl = getDataSourceUrl(configObjectRef.current, category, "getAll");
            return deduplicateOrRun(key, () =>
                runGetAllFetch(
                    {
                        category,
                        key,
                        mergedFilters,
                        hasAnyParams,
                        parentContext,
                        activeTenantId,
                        dataSourceUrl,
                    },
                    {
                        setCategoryData,
                        setFilteredData,
                        putItems,
                        nextRequestId,
                        isCurrentRequest,
                        markAnswered,
                        dispatch,
                    },
                ),
            );
        },
        [
            activeTenantId,
            preserveCategories,
            getSystemItems,
            buildCacheKey,
            dataByCategoryRef,
            hasFilteredData,
            getFilteredData,
            setCategoryData,
            setFilteredData,
            putItems,
            deduplicateOrRun,
            nextRequestId,
            isCurrentRequest,
            markAnswered,
            dispatch,
        ],
    );

    const getAssignedItems = useCallback(
        async (
            category: string,
            filters: DashboardFilters | null = null,
        ): Promise<FetchResult | undefined> => {
            if (!category || !activeTenantId) return;
            const key = buildCacheKey(category, filters, "assigned");
            if (hasFilteredData(key)) {
                return {
                    // `hasFilteredData` guarantees a stored list.
                    data: getFilteredData(key) ?? [],
                    metadata: { allowed: true },
                };
            }
            return deduplicateOrRun(key, () =>
                runAssignedFetch(
                    { category, filters, key, activeTenantId },
                    {
                        setFilteredData,
                        putItems,
                        nextRequestId,
                        isCurrentRequest,
                        markAnswered,
                        dispatch,
                    },
                ),
            );
        },
        [
            activeTenantId,
            buildCacheKey,
            hasFilteredData,
            getFilteredData,
            setFilteredData,
            putItems,
            deduplicateOrRun,
            nextRequestId,
            isCurrentRequest,
            markAnswered,
            dispatch,
        ],
    );

    useEffect(() => {
        if (!Array.isArray(preloadSystemCategories)) return;
        preloadSystemCategories.forEach((categoryName: string) => {
            getSystemItems(categoryName);
        });
    }, [preloadSystemCategories, getSystemItems]);

    return { getAllItems, getSystemItems, getAssignedItems };
}

// Resolves the custom fetch URL for a given category action from `dataSource`
// config. Returns `undefined` when no override is configured or when the URL
// does not start with `/api/` (security guard — logs and falls back to default).
// Exported for unit testing only — not part of the public hook API.
export function getDataSourceUrl(
    configObject: ReceivedCategoryConfigs,
    category: string,
    action: keyof DataSourceMap,
): string | undefined {
    const url = readProperty(
        readProperty(configObject[category], "dataSource"),
        action,
    );
    if (url === undefined) return undefined;
    if (!String(url).startsWith("/api/")) {
        console.error(
            `[dataSource] Invalid URL for ${category}.${action}: "${url}". ` +
            `Must start with /api/. Falling back to default.`,
        );
        return undefined;
    }
    // A string by contract; the fetch stringifies any other value the same way.
    return String(url);
}

function mergeDataAndFilters(
    data: DashboardFilters | null,
    filters: DashboardFilters | null,
): QueryFilters {
    return {
        ...(data && typeof data === "object" ? data : {}),
        ...filters,
    };
}

type GetAllCacheCtx = {
    dataByCategoryRef: { current: CategoryCache };
    hasFilteredData: (key: CacheKey) => boolean;
    getFilteredData: (key: CacheKey) => DashboardItem[] | undefined;
};

function readGetAllCache(
    category: string,
    key: string,
    hasAnyParams: boolean,
    ctx: GetAllCacheCtx,
): FetchResult | null {
    if (hasAnyParams && ctx.hasFilteredData(key)) {
        return {
            // `hasFilteredData` guarantees a stored list.
            data: ctx.getFilteredData(key) ?? [],
            metadata: { allowed: true },
        };
    }
    const cached = Array.isArray(
        ctx.dataByCategoryRef.current?.[category],
    )
        ? ctx.dataByCategoryRef.current[category]
        : null;
    if (cached && !hasAnyParams) {
        return { data: cached, metadata: { allowed: true } };
    }
    return null;
}

type SystemFetchCtx = {
    setSystemCategoryData: CacheManager["setSystemCategoryData"];
    nextRequestId: InflightManager["nextRequestId"];
    isCurrentRequest: InflightManager["isCurrentRequest"];
    dispatch: CategoryStatusManager["dispatch"];
};

// Single-fetch system path. Mirrors `runGetAllFetch`/`applyGetAllResponse`:
// dispatches the full FETCH_START → SUCCESS/ERROR lifecycle so the system
// status key (`system.<cat>`) never strands on `loading`.
// Exported for unit testing only — not part of the public hook API.
export async function fetchSystemCategory(
    category: string,
    filters: DashboardFilters | null | undefined,
    ctx: SystemFetchCtx,
): Promise<FetchResult> {
    const key = `system.${category}`;
    const currentReqId = ctx.nextRequestId(key, "system");
    const reqId = String(currentReqId);
    ctx.dispatch(key, { type: "FETCH_START", reqId });
    try {
        const response: unknown = await getCall("/api/global/data", {
            category,
            filters: filters ? JSON.stringify(filters) : undefined,
        });
        return applySystemResponse(
            category,
            response,
            reqId,
            currentReqId,
            ctx,
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message : String(error);
        if (ctx.isCurrentRequest(key, currentReqId, "system")) {
            ctx.dispatch(key, {
                type: "FETCH_ERROR",
                reqId,
                error: message,
            });
        }
        throw error;
    }
}

function applySystemResponse(
    category: string,
    response: unknown,
    reqId: string,
    currentReqId: number,
    ctx: SystemFetchCtx,
): FetchResult {
    const key = `system.${category}`;
    // Guard 2: drop stale system response before writing to cache.
    if (!ctx.isCurrentRequest(key, currentReqId, "system")) {
        ctx.dispatch(key, {
            type: "FETCH_ERROR",
            reqId,
            error: "superseded",
        });
        return { data: [], metadata: { allowed: false } };
    }
    const message = readResponseError(response);
    if (message !== null) {
        console.error("Error fetching system data:", message);
        ctx.dispatch(key, { type: "FETCH_ERROR", reqId, error: message });
        return { data: [], metadata: { allowed: false } };
    }
    const result = readListValue(response);
    // System data is not indexed — no tenant scoping, no identity-based navigation.
    ctx.setSystemCategoryData(category, result);
    ctx.dispatch(key, { type: "FETCH_SUCCESS", reqId });
    return { data: result, metadata: { allowed: true } };
}

type GetAllFetchInput = {
    category: string;
    key: string;
    mergedFilters: QueryFilters;
    hasAnyParams: boolean;
    parentContext: ParentContext | undefined;
    activeTenantId: string | undefined;
    dataSourceUrl?: string;
};

type GetAllFetchCtx = {
    setCategoryData: CacheManager["setCategoryData"];
    setFilteredData: CacheManager["setFilteredData"];
    putItems: CacheManager["putItems"];
    nextRequestId: InflightManager["nextRequestId"];
    isCurrentRequest: InflightManager["isCurrentRequest"];
    markAnswered: InflightManager["markAnswered"];
    dispatch: CategoryStatusManager["dispatch"];
};

async function runGetAllFetch(
    input: GetAllFetchInput,
    ctx: GetAllFetchCtx,
): Promise<FetchResult> {
    const { category, key } = input;
    const currentReqId = ctx.nextRequestId(key);
    const reqId = String(currentReqId);
    ctx.dispatch(key, { type: "FETCH_START", reqId });
    try {
        const response: unknown = await getCall(
            input.dataSourceUrl ?? "/api/getData",
            buildGetAllRequestParams(input),
        );
        return applyGetAllResponse(input, response, reqId, currentReqId, ctx);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : String(error);
        if (ctx.isCurrentRequest(key, currentReqId)) {
            ctx.dispatch(key, {
                type: "FETCH_ERROR",
                reqId,
                error: message,
            });
        }
        throw error;
    }
}

function buildGetAllRequestParams(
    input: GetAllFetchInput,
): GetCallParams {
    const { category, activeTenantId, mergedFilters, parentContext } = input;
    const params: GetCallParams = {
        category,
        activeTenantId: activeTenantId ? activeTenantId : null,
    };
    if (parentContext?.parentCategory) {
        params.parentCategory = parentContext.parentCategory;
    }
    if (parentContext?.parentItemId) {
        params.parentItemId = parentContext.parentItemId;
    }
    if (Object.keys(mergedFilters).length > 0) {
        params.filters = JSON.stringify(mergedFilters);
    }
    return params;
}

function applyGetAllResponse(
    input: GetAllFetchInput,
    response: unknown,
    reqId: string,
    currentReqId: number,
    ctx: GetAllFetchCtx,
): FetchResult {
    const { category, key, hasAnyParams } = input;
    // Guard 2: explicit supersede check before any cache write or SUCCESS.
    if (!ctx.isCurrentRequest(key, currentReqId)) {
        ctx.dispatch(key, {
            type: "FETCH_ERROR",
            reqId,
            error: "superseded",
        });
        return { data: [], metadata: { allowed: false } };
    }
    const message = readResponseError(response);
    if (message !== null) {
        console.error("Error fetching data:", message);
        ctx.dispatch(key, { type: "FETCH_ERROR", reqId, error: message });
        return { data: [], metadata: { allowed: false } };
    }
    const result = readListValue(response);
    const allowed = readListAllowed(response);
    if (!hasAnyParams) {
        ctx.setCategoryData(category, result);
    } else {
        ctx.setFilteredData(key, result);
    }
    // The item index is shared by all lists of the category: newest rows win.
    if (ctx.markAnswered(category, currentReqId) && Array.isArray(result)) {
        ctx.putItems(category, result);
    }
    ctx.dispatch(key, { type: "FETCH_SUCCESS", reqId });
    return { data: result, metadata: { allowed } };
}

type AssignedFetchInput = {
    category: string;
    filters: DashboardFilters | null;
    key: string;
    activeTenantId: string;
};

type AssignedFetchCtx = {
    setFilteredData: CacheManager["setFilteredData"];
    putItems: CacheManager["putItems"];
    nextRequestId: InflightManager["nextRequestId"];
    isCurrentRequest: InflightManager["isCurrentRequest"];
    markAnswered: InflightManager["markAnswered"];
    dispatch: CategoryStatusManager["dispatch"];
};

async function runAssignedFetch(
    input: AssignedFetchInput,
    ctx: AssignedFetchCtx,
): Promise<FetchResult> {
    const { category, key, filters, activeTenantId } = input;
    const currentReqId = ctx.nextRequestId(key);
    const reqId = String(currentReqId);
    ctx.dispatch(key, { type: "FETCH_START", reqId });
    try {
        const params: GetCallParams = { category, activeTenantId };
        if (filters && Object.keys(filters).length > 0) {
            params.filters = JSON.stringify(filters);
        }
        const response: unknown = await getCall(
            "/api/getAssignedItems",
            params,
        );
        return applyAssignedResponse(
            input,
            response,
            reqId,
            currentReqId,
            ctx,
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message : String(error);
        if (ctx.isCurrentRequest(key, currentReqId)) {
            ctx.dispatch(key, {
                type: "FETCH_ERROR",
                reqId,
                error: message,
            });
        }
        throw error;
    }
}

function applyAssignedResponse(
    input: AssignedFetchInput,
    response: unknown,
    reqId: string,
    currentReqId: number,
    ctx: AssignedFetchCtx,
): FetchResult {
    const { category, key } = input;
    if (!ctx.isCurrentRequest(key, currentReqId)) {
        ctx.dispatch(key, {
            type: "FETCH_ERROR",
            reqId,
            error: "superseded",
        });
        return { data: [], metadata: { allowed: false } };
    }
    const message = readResponseError(response);
    if (message !== null) {
        console.error("Error fetching assigned items:", message);
        ctx.dispatch(key, { type: "FETCH_ERROR", reqId, error: message });
        return { data: [], metadata: { allowed: false } };
    }
    const result = readListValue(response);
    const allowed = readListAllowed(response);
    ctx.setFilteredData(key, result);
    // The item index is shared by all lists of the category: newest rows win.
    if (ctx.markAnswered(category, currentReqId) && Array.isArray(result)) {
        ctx.putItems(category, result);
    }
    ctx.dispatch(key, { type: "FETCH_SUCCESS", reqId });
    return { data: result, metadata: { allowed } };
}
