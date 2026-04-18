import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

// Same rationale as useScopeManager.test.ts: the `@moix197/base-ui` barrel
// transitively pulls in modules that don't resolve in vitest. Mock the
// single symbol this hook consumes.
vi.mock("@moix197/base-ui", () => ({
    postCall: vi.fn(),
}));

import { postCall } from "@moix197/base-ui";
import { useBulkFetch } from "../hooks/useBulkFetch";
import { buildCacheKey as buildCacheKeyPure } from "../utils/cacheKeys";
import type { CacheManager } from "../hooks/useCacheManager";
import type { CategoryStatusManager } from "../hooks/useCategoryStatus";
import type { InflightManager } from "../hooks/useInflightManager";

type AnyFn = ReturnType<typeof vi.fn>;
type MockCacheManager = CacheManager & {
    buildCacheKey: AnyFn;
    getCachedData: AnyFn;
    setCategoryData: AnyFn;
    setSystemCategoryData: AnyFn;
    setFilteredData: AnyFn;
};
type MockInflightManager = InflightManager & {
    isInflight: AnyFn;
    nextRequestId: AnyFn;
    isCurrentRequest: AnyFn;
};
type MockStatusManager = CategoryStatusManager & { dispatch: AnyFn };

const TENANT = "tenant1";

function makeCacheManager(
    overrides?: Partial<CacheManager>,
): MockCacheManager {
    return {
        dataByCategory: {} as Record<string, any>,
        systemDataByCategory: {} as Record<string, any>,
        cacheVersion: 0,
        configObject: {} as Record<string, any>,
        dataByCategoryRef: { current: {} },
        buildCacheKey: vi.fn((category: string, filters: any) =>
            buildCacheKeyPure(category, TENANT, filters),
        ),
        setCategoryData: vi.fn(),
        setSystemCategoryData: vi.fn(),
        incrementCacheVersion: vi.fn(),
        setFilteredData: vi.fn(),
        getFilteredData: vi.fn(),
        hasFilteredData: vi.fn(),
        getCachedData: vi.fn().mockReturnValue(null),
        updateFrontData: vi.fn(),
        attachItemToFrontData: vi.fn(),
        removeItemFromFrontData: vi.fn(),
        clearCategoryCache: vi.fn().mockReturnValue([]),
        updateFilteredCachesForItem: vi.fn(),
        resetOnScopeChange: vi.fn(),
        ...overrides,
    } as MockCacheManager;
}

function makeInflightManager(
    overrides?: Partial<InflightManager>,
): MockInflightManager {
    let counter = 0;
    return {
        deduplicateOrRun: vi.fn(async (_key, fn) => fn()),
        nextRequestId: vi.fn(() => ++counter),
        isCurrentRequest: vi.fn().mockReturnValue(true),
        isInflight: vi.fn().mockReturnValue(false),
        clearInflight: vi.fn(),
        clearInflightKey: vi.fn(),
        ...overrides,
    } as MockInflightManager;
}

function makeStatusManager(
    overrides?: Partial<CategoryStatusManager>,
): MockStatusManager {
    return {
        getStatus: vi.fn().mockReturnValue({ phase: "idle" }),
        dispatch: vi.fn(),
        isAnyLoading: vi.fn().mockReturnValue(false),
        resetAll: vi.fn(),
        ...overrides,
    } as MockStatusManager;
}

type Managers = {
    cacheManager: MockCacheManager;
    inflightManager: MockInflightManager;
    statusManager: MockStatusManager;
};

function makeManagers(overrides?: Partial<Managers>): Managers {
    return {
        cacheManager: overrides?.cacheManager ?? makeCacheManager(),
        inflightManager:
            overrides?.inflightManager ?? makeInflightManager(),
        statusManager: makeStatusManager(),
    };
}

function mountHook(managers: Managers, activeTenantId = TENANT) {
    return renderHook(() =>
        useBulkFetch({
            activeTenantId,
            cacheManager: managers.cacheManager,
            statusManager: managers.statusManager,
            inflightManager: managers.inflightManager,
        }),
    );
}

beforeEach(() => {
    vi.mocked(postCall).mockReset();
    vi.mocked(postCall).mockResolvedValue({
        err: false,
        result: { results: {} },
    });
});

describe("useBulkFetch", () => {
    it("skips categories already in cache", async () => {
        const managers = makeManagers();
        managers.cacheManager.getCachedData.mockImplementation(
            (category: string) => (category === "tasks" ? [{ _id: "t1" }] : null),
        );
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    projects: { value: [{ _id: "p1" }], allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([
                { category: "tasks" },
                { category: "projects" },
            ]);
        });

        expect(postCall).toHaveBeenCalledTimes(1);
        const body = vi.mocked(postCall).mock.calls[0][1] as any;
        expect(body.requests).toHaveLength(1);
        expect(body.requests[0].category).toBe("projects");
    });

    it("skips categories already in-flight (no duplicate FETCH_START dispatched)", async () => {
        const managers = makeManagers();
        managers.inflightManager.isInflight.mockImplementation(
            (key: string) => key.startsWith("tasks::"),
        );
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    projects: { value: [{ _id: "p1" }], allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([
                { category: "tasks" },
                { category: "projects" },
            ]);
        });

        const dispatched = managers.statusManager.dispatch.mock.calls.filter(
            ([, action]) => action.type === "FETCH_START",
        );
        expect(dispatched).toHaveLength(1);
        const [, startAction] = dispatched[0];
        const [key] = dispatched[0];
        expect(key).toContain("projects");
        void startAction;
    });

    it("dispatches FETCH_START for each uncached, non-inflight category before the request", async () => {
        const managers = makeManagers();
        vi.mocked(postCall).mockImplementation(async () => {
            expect(managers.statusManager.dispatch).toHaveBeenCalledWith(
                expect.stringContaining("tasks"),
                expect.objectContaining({ type: "FETCH_START" }),
            );
            expect(managers.statusManager.dispatch).toHaveBeenCalledWith(
                expect.stringContaining("projects"),
                expect.objectContaining({ type: "FETCH_START" }),
            );
            return { err: false, result: { results: {} } };
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([
                { category: "tasks" },
                { category: "projects" },
            ]);
        });
    });

    it("writes unfiltered results to main cache and dispatches FETCH_SUCCESS", async () => {
        const managers = makeManagers();
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    tasks: { value: [{ _id: "t1" }], allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([{ category: "tasks" }]);
        });

        expect(managers.cacheManager.setCategoryData).toHaveBeenCalledWith(
            "tasks",
            [{ _id: "t1" }],
        );
        expect(managers.cacheManager.setFilteredData).not.toHaveBeenCalled();
        expect(managers.statusManager.dispatch).toHaveBeenCalledWith(
            expect.stringContaining("tasks"),
            expect.objectContaining({ type: "FETCH_SUCCESS" }),
        );
    });

    it("writes filtered results to the filtered cache keyed by buildCacheKey", async () => {
        const managers = makeManagers();
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    tasks: { value: [{ _id: "t2" }], allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);
        const filters = { status: "open" };

        await act(async () => {
            await result.current([{ category: "tasks", filters }]);
        });

        const expectedKey = buildCacheKeyPure("tasks", TENANT, filters);
        expect(managers.cacheManager.setFilteredData).toHaveBeenCalledWith(
            expectedKey,
            [{ _id: "t2" }],
        );
        expect(managers.cacheManager.setCategoryData).not.toHaveBeenCalled();
    });

    it("dispatches FETCH_ERROR per-category for failed categories without affecting successes", async () => {
        const managers = makeManagers();
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    tasks: { value: [], allowed: false, error: "Not authorized" },
                    projects: { value: [{ _id: "p1" }], allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([
                { category: "tasks" },
                { category: "projects" },
            ]);
        });

        expect(managers.statusManager.dispatch).toHaveBeenCalledWith(
            expect.stringContaining("tasks"),
            expect.objectContaining({
                type: "FETCH_ERROR",
                error: "Not authorized",
            }),
        );
        expect(managers.cacheManager.setCategoryData).toHaveBeenCalledWith(
            "projects",
            [{ _id: "p1" }],
        );
    });

    it("uses the same buildCacheKey helper as useDataFetcher (identity-preserving key shape)", async () => {
        const managers = makeManagers();
        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([
                { category: "tasks", filters: { status: "open" } },
            ]);
        });

        expect(managers.cacheManager.buildCacheKey).toHaveBeenCalledWith(
            "tasks",
            { status: "open" },
        );
    });

    it("no-ops when activeTenantId is undefined", async () => {
        const managers = makeManagers();
        const { result } = renderHook(() =>
            useBulkFetch({
                activeTenantId: undefined,
                cacheManager: managers.cacheManager,
                statusManager: managers.statusManager,
                inflightManager: managers.inflightManager,
            }),
        );

        await act(async () => {
            await result.current([{ category: "tasks" }]);
        });

        expect(postCall).not.toHaveBeenCalled();
    });

    it("skips system.* entries whose fetchCategory is already in systemDataByCategory", async () => {
        const managers = makeManagers({
            cacheManager: makeCacheManager({
                systemDataByCategory: { plans: [{ _id: "plan1" }] },
            }),
        });
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    "system.merchantAccounts": {
                        value: [{ _id: "m1" }],
                        allowed: true,
                    },
                },
            },
        });

        const { result } = renderHook(() =>
            useBulkFetch({
                activeTenantId: TENANT,
                cacheManager: managers.cacheManager,
                statusManager: managers.statusManager,
                inflightManager: managers.inflightManager,
            }),
        );

        await act(async () => {
            await result.current([
                { category: "system.plans" },
                { category: "system.merchantAccounts" },
            ]);
        });

        const body = vi.mocked(postCall).mock.calls[0][1] as any;
        expect(body.requests).toHaveLength(1);
        expect(body.requests[0].category).toBe("system.merchantAccounts");
    });

    it("drops a stale bulk result when isCurrentRequest returns false (guards against single-fetch winning the race)", async () => {
        const managers = makeManagers();
        // Simulate a concurrent getAllItems bumping the reqId — our bulk's
        // stashed reqId is no longer current.
        managers.inflightManager.isCurrentRequest.mockReturnValue(false);
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    tasks: { value: [{ _id: "stale" }], allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([{ category: "tasks" }]);
        });

        expect(managers.cacheManager.setCategoryData).not.toHaveBeenCalled();
        expect(managers.statusManager.dispatch).toHaveBeenCalledWith(
            expect.stringContaining("tasks"),
            expect.objectContaining({
                type: "FETCH_ERROR",
                error: "superseded",
            }),
        );
    });

    it("routes system.* entries to setSystemCategoryData under the stripped category name", async () => {
        const managers = makeManagers();
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    "system.plans": {
                        value: [{ _id: "plan1" }],
                        allowed: true,
                    },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([{ category: "system.plans" }]);
        });

        expect(managers.cacheManager.setSystemCategoryData).toHaveBeenCalledWith(
            "plans",
            [{ _id: "plan1" }],
        );
    });

    it("top-level response.err fails all planned categories with FETCH_ERROR", async () => {
        const managers = makeManagers();
        vi.mocked(postCall).mockResolvedValue({
            err: { message: "boom" },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([
                { category: "tasks" },
                { category: "projects" },
            ]);
        });

        const errors = managers.statusManager.dispatch.mock.calls.filter(
            ([, action]) => action.type === "FETCH_ERROR",
        );
        expect(errors).toHaveLength(2);
        expect(managers.cacheManager.setCategoryData).not.toHaveBeenCalled();
    });
});
