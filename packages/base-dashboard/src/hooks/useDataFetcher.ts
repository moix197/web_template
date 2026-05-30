import { useCallback, useEffect, useRef } from "react";
import { getCall } from "@moix197/base-ui";
import type {
    DataSourceMap,
    FetchResult,
    ParentContext,
} from "../types/dashboard.types";
import type { CacheManager } from "./useCacheManager";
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
};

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
    } = inflightManager;

    const { dispatch } = statusManager;

    const getSystemItems = useCallback(
        async (
            category: string,
            filters?: any,
        ): Promise<FetchResult<any[]> | undefined> => {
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
            data: any = null,
            filters: any = null,
            parentContext?: ParentContext,
        ): Promise<FetchResult<any[]> | undefined> => {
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
            dispatch,
        ],
    );

    const getAssignedItems = useCallback(
        async (
            category: string,
            filters: any = null,
        ): Promise<FetchResult<any[]> | undefined> => {
            if (!category || !activeTenantId) return;
            const key = buildCacheKey(category, filters, "assigned");
            if (hasFilteredData(key)) {
                return {
                    data: getFilteredData(key),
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
            dispatch,
        ],
    );

    useEffect(() => {
        if (!Array.isArray(preloadSystemCategories)) return;
        preloadSystemCategories.forEach((categoryName) => {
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
    configObject: Record<string, any>,
    category: string,
    action: keyof DataSourceMap,
): string | undefined {
    const url = configObject[category]?.dataSource?.[action];
    if (url !== undefined && !String(url).startsWith("/api/")) {
        console.error(
            `[dataSource] Invalid URL for ${category}.${action}: "${url}". ` +
            `Must start with /api/. Falling back to default.`,
        );
        return undefined;
    }
    return url;
}

function mergeDataAndFilters(data: any, filters: any): Record<string, any> {
    return {
        ...(data && typeof data === "object" ? data : {}),
        ...filters,
    };
}

type GetAllCacheCtx = {
    dataByCategoryRef: { current: Record<string, any> };
    hasFilteredData: (key: string) => boolean;
    getFilteredData: (key: string) => any;
};

function readGetAllCache(
    category: string,
    key: string,
    hasAnyParams: boolean,
    ctx: GetAllCacheCtx,
): FetchResult<any[]> | null {
    if (hasAnyParams && ctx.hasFilteredData(key)) {
        return {
            data: ctx.getFilteredData(key),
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
    filters: any,
    ctx: SystemFetchCtx,
): Promise<FetchResult<any[]>> {
    const key = `system.${category}`;
    const currentReqId = ctx.nextRequestId(category, "system");
    const reqId = String(currentReqId);
    ctx.dispatch(key, { type: "FETCH_START", reqId });
    try {
        const response = await getCall("/api/global/data", {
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
        if (ctx.isCurrentRequest(category, currentReqId, "system")) {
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
    response: any,
    reqId: string,
    currentReqId: number,
    ctx: SystemFetchCtx,
): FetchResult<any[]> {
    const key = `system.${category}`;
    // Guard 2: drop stale system response before writing to cache.
    if (!ctx.isCurrentRequest(category, currentReqId, "system")) {
        ctx.dispatch(key, {
            type: "FETCH_ERROR",
            reqId,
            error: "superseded",
        });
        return { data: [], metadata: { allowed: false } };
    }
    if (response?.err) {
        const message = response.err?.message || String(response.err);
        console.error("Error fetching system data:", message);
        ctx.dispatch(key, { type: "FETCH_ERROR", reqId, error: message });
        return { data: [], metadata: { allowed: false } };
    }
    const result = response?.result?.value ?? [];
    // System data is not indexed — no tenant scoping, no identity-based navigation.
    ctx.setSystemCategoryData(category, result);
    ctx.dispatch(key, { type: "FETCH_SUCCESS", reqId });
    return { data: result, metadata: { allowed: true } };
}

type GetAllFetchInput = {
    category: string;
    key: string;
    mergedFilters: Record<string, any>;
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
    dispatch: CategoryStatusManager["dispatch"];
};

async function runGetAllFetch(
    input: GetAllFetchInput,
    ctx: GetAllFetchCtx,
): Promise<FetchResult<any[]>> {
    const { category, key } = input;
    const currentReqId = ctx.nextRequestId(category);
    const reqId = String(currentReqId);
    ctx.dispatch(key, { type: "FETCH_START", reqId });
    try {
        const response = await getCall(
            input.dataSourceUrl ?? "/api/getData",
            buildGetAllRequestParams(input),
        );
        return applyGetAllResponse(input, response, reqId, currentReqId, ctx);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : String(error);
        if (ctx.isCurrentRequest(category, currentReqId)) {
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
): Record<string, any> {
    const { category, activeTenantId, mergedFilters, parentContext } = input;
    const params: Record<string, any> = {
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
    response: any,
    reqId: string,
    currentReqId: number,
    ctx: GetAllFetchCtx,
): FetchResult<any[]> {
    const { category, key, hasAnyParams } = input;
    // Guard 2: explicit supersede check before any cache write or SUCCESS.
    if (!ctx.isCurrentRequest(category, currentReqId)) {
        ctx.dispatch(key, {
            type: "FETCH_ERROR",
            reqId,
            error: "superseded",
        });
        return { data: [], metadata: { allowed: false } };
    }
    if (response?.err) {
        const message = response.err?.message || String(response.err);
        console.error("Error fetching data:", message);
        ctx.dispatch(key, { type: "FETCH_ERROR", reqId, error: message });
        return { data: [], metadata: { allowed: false } };
    }
    const result = response?.result?.value ?? [];
    const allowed = response?.result?.allowed ?? true;
    if (!hasAnyParams) {
        ctx.setCategoryData(category, result);
    } else {
        ctx.setFilteredData(key, result);
    }
    if (Array.isArray(result)) {
        ctx.putItems(category, result);
    }
    ctx.dispatch(key, { type: "FETCH_SUCCESS", reqId });
    return { data: result, metadata: { allowed } };
}

type AssignedFetchInput = {
    category: string;
    filters: any;
    key: string;
    activeTenantId: string;
};

type AssignedFetchCtx = {
    setFilteredData: CacheManager["setFilteredData"];
    putItems: CacheManager["putItems"];
    nextRequestId: InflightManager["nextRequestId"];
    isCurrentRequest: InflightManager["isCurrentRequest"];
    dispatch: CategoryStatusManager["dispatch"];
};

async function runAssignedFetch(
    input: AssignedFetchInput,
    ctx: AssignedFetchCtx,
): Promise<FetchResult<any[]>> {
    const { category, key, filters, activeTenantId } = input;
    const currentReqId = ctx.nextRequestId(category);
    const reqId = String(currentReqId);
    ctx.dispatch(key, { type: "FETCH_START", reqId });
    try {
        const params: Record<string, any> = { category, activeTenantId };
        if (filters && Object.keys(filters).length > 0) {
            params.filters = JSON.stringify(filters);
        }
        const response = await getCall("/api/getAssignedItems", params);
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
        if (ctx.isCurrentRequest(category, currentReqId)) {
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
    response: any,
    reqId: string,
    currentReqId: number,
    ctx: AssignedFetchCtx,
): FetchResult<any[]> {
    const { category, key } = input;
    if (!ctx.isCurrentRequest(category, currentReqId)) {
        ctx.dispatch(key, {
            type: "FETCH_ERROR",
            reqId,
            error: "superseded",
        });
        return { data: [], metadata: { allowed: false } };
    }
    if (response?.err) {
        const message = response.err?.message || String(response.err);
        console.error("Error fetching assigned items:", message);
        ctx.dispatch(key, { type: "FETCH_ERROR", reqId, error: message });
        return { data: [], metadata: { allowed: false } };
    }
    const result = response?.result?.value ?? [];
    const allowed = response?.result?.allowed ?? true;
    ctx.setFilteredData(key, result);
    if (Array.isArray(result)) {
        ctx.putItems(category, result);
    }
    ctx.dispatch(key, { type: "FETCH_SUCCESS", reqId });
    return { data: result, metadata: { allowed } };
}
