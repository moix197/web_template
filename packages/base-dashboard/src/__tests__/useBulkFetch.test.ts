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
import { readProperty } from "@moix197/helpers";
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
    putItems: AnyFn;
};
type MockInflightManager = InflightManager & {
    isInflight: AnyFn;
    nextRequestId: AnyFn;
    isCurrentRequest: AnyFn;
};
type MockStatusManager = CategoryStatusManager & { dispatch: AnyFn };

const TENANT = "tenant1";

/** JSON body of the first `postCall` (the bulk request is never sent as a string). */
function firstPostBody() {
    const body = vi.mocked(postCall).mock.calls[0]?.[1];
    if (typeof body !== "object" || body === null) {
        throw new Error("expected postCall to be called with a JSON body");
    }
    return body;
}

function makeCacheManager(
    overrides?: Partial<CacheManager>,
): MockCacheManager {
    return {
        dataByCategory: {},
        systemDataByCategory: {},
        cacheVersion: 0,
        configObject: {},
        dataByCategoryRef: { current: {} },
        buildCacheKey: vi.fn((category: string, filters: Record<string, unknown> | null | undefined) =>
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
        putItems: vi.fn(),
        getItem: vi.fn(),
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
        supersedeCategory: vi.fn(() => []),
        markAnswered: vi.fn(() => true),
        ...overrides,
    } as MockInflightManager;
}

// Mirrors the real `useInflightManager` map semantics: `deduplicateOrRun`
// inserts under `key` synchronously and auto-deletes in `finally`, so
// `isInflight(key)` reflects mid-flight registration. Used by tests that
// assert the bulk's inflight-map presence / sibling dedup against it.
function makeRealishInflightManager(): MockInflightManager {
    const regular = new Map<string, Promise<unknown>>();
    const system = new Map<string, Promise<unknown>>();
    let counter = 0;
    const mapFor = (scope: string) => (scope === "system" ? system : regular);
    const deduplicateOrRun = vi.fn(
        async (key: string, fn: () => Promise<unknown>, scope = "regular") => {
            const map = mapFor(scope);
            const existing = map.get(key);
            if (existing) return existing;
            const promise = (async () => {
                try {
                    return await fn();
                } finally {
                    map.delete(key);
                }
            })();
            map.set(key, promise);
            return promise;
        },
    );
    const isInflight = vi.fn((key: string, scope = "regular") =>
        mapFor(scope).has(key),
    );
    return {
        deduplicateOrRun,
        nextRequestId: vi.fn(() => ++counter),
        isCurrentRequest: vi.fn().mockReturnValue(true),
        isInflight,
        clearInflight: vi.fn(),
        supersedeCategory: vi.fn(() => []),
        markAnswered: vi.fn(() => true),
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
        const body = firstPostBody();
        expect(body.requests).toHaveLength(1);
        expect(readProperty(readProperty(body.requests, "0"), "category")).toBe("projects");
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
        const [, startAction] = dispatched[0]!;
        const [key] = dispatched[0]!;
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

    it("does not cache a denied parent-scoped entry as an empty success", async () => {
        const managers = makeManagers();
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: { results: { comments: { value: [], allowed: false } } },
        });
        const { result } = mountHook(managers);
        const filters = { scopeId: "t1" };

        await act(async () => {
            await result.current([
                { category: "comments", filters, parentCategory: "tasks", parentItemId: "t1" },
            ]);
        });

        expect(managers.cacheManager.setFilteredData).not.toHaveBeenCalled();
        expect(managers.cacheManager.putItems).not.toHaveBeenCalled();
        const key = buildCacheKeyPure("comments", TENANT, filters);
        expect(managers.statusManager.dispatch).toHaveBeenCalledWith(key, { type: "INVALIDATE" });
        expect(managers.statusManager.dispatch).not.toHaveBeenCalledWith(
            key,
            expect.objectContaining({ type: "FETCH_SUCCESS" }),
        );
    });

    it("still caches an unscoped denied entry (the role lacks the grant)", async () => {
        const managers = makeManagers();
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: { results: { plans: { value: [], allowed: false } } },
        });
        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([{ category: "plans" }]);
        });

        expect(managers.cacheManager.setCategoryData).toHaveBeenCalledWith("plans", []);
    });

    it("forwards parentCategory/parentItemId in the bulk payload", async () => {
        const managers = makeManagers();
        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([
                { category: "comments", filters: { scopeId: "t1" }, parentCategory: "tasks", parentItemId: "t1" },
            ]);
        });

        expect(postCall).toHaveBeenCalledWith("/api/getBulkData", {
            activeTenantId: TENANT,
            requests: [expect.objectContaining({ category: "comments", parentCategory: "tasks", parentItemId: "t1" })],
        });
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

        const body = firstPostBody();
        expect(body.requests).toHaveLength(1);
        expect(readProperty(readProperty(body.requests, "0"), "category")).toBe("system.merchantAccounts");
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

    it("putItems is called for a full-list (no filters) response", async () => {
        const managers = makeManagers();
        const items = [{ _id: "t1", seqId: "1" }, { _id: "t2", seqId: "2" }];
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    tasks: { value: items, allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([{ category: "tasks" }]);
        });

        expect(managers.cacheManager.putItems).toHaveBeenCalledWith(
            "tasks",
            items,
        );
    });

    it("putItems is called for a filtered response", async () => {
        const managers = makeManagers();
        const items = [{ _id: "t3", seqId: "3" }];
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    tasks: { value: items, allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([
                { category: "tasks", filters: { status: "open" } },
            ]);
        });

        expect(managers.cacheManager.putItems).toHaveBeenCalledWith(
            "tasks",
            items,
        );
    });

    it("putItems is NOT called for a system response", async () => {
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

        expect(managers.cacheManager.setSystemCategoryData).toHaveBeenCalledTimes(1);
        expect(managers.cacheManager.putItems).not.toHaveBeenCalled();
    });

    it("putItems is NOT called when the response value is not an array", async () => {
        // `processPlannedRequest` only coerces nullish values to `[]` via `value ?? []`,
        // so a non-array, non-nullish value (defensive case) flows through and the
        // `Array.isArray` guard inside `writeResultToCache` is what protects `putItems`.
        const managers = makeManagers();
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: {
                results: {
                    tasks: { value: "not-an-array", allowed: true },
                },
            },
        });

        const { result } = mountHook(managers);

        await act(async () => {
            await result.current([{ category: "tasks" }]);
        });

        expect(managers.cacheManager.putItems).not.toHaveBeenCalled();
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

    it("registers each surviving planned request in the inflight map while the POST is pending", async () => {
        const managers = makeManagers({
            inflightManager: makeRealishInflightManager(),
        });
        let resolvePost!: (v: unknown) => void;
        vi.mocked(postCall).mockReturnValue(
            new Promise<unknown>((r) => {
                resolvePost = r;
            }),
        );

        const { result } = mountHook(managers);

        let pending!: Promise<void>;
        await act(async () => {
            pending = result.current([
                { category: "tasks" },
                { category: "projects" },
            ]);
        });

        const tasksKey = buildCacheKeyPure("tasks", TENANT, null);
        const projectsKey = buildCacheKeyPure("projects", TENANT, null);
        expect(managers.inflightManager.isInflight(tasksKey)).toBe(true);
        expect(managers.inflightManager.isInflight(projectsKey)).toBe(true);

        await act(async () => {
            resolvePost({
                err: false,
                result: {
                    results: {
                        tasks: { value: [{ _id: "t1" }], allowed: true },
                        projects: { value: [{ _id: "p1" }], allowed: true },
                    },
                },
            });
            await pending;
        });

        expect(managers.inflightManager.isInflight(tasksKey)).toBe(false);
        expect(managers.inflightManager.isInflight(projectsKey)).toBe(false);
    });

    it("concurrent sibling deduplicateOrRun call with the same cache key shares the bulk promise (no second fetch)", async () => {
        const managers = makeManagers({
            inflightManager: makeRealishInflightManager(),
        });
        let resolvePost!: (v: unknown) => void;
        vi.mocked(postCall).mockReturnValue(
            new Promise<unknown>((r) => {
                resolvePost = r;
            }),
        );

        const { result } = mountHook(managers);

        let bulkPending!: Promise<void>;
        await act(async () => {
            bulkPending = result.current([{ category: "tasks" }]);
        });

        // Simulate a sibling `getAllItems("tasks")` entering `deduplicateOrRun`
        // with the same cache key. Its async fn must NOT be invoked — the
        // bulk's inflight entry owns the key.
        const tasksKey = buildCacheKeyPure("tasks", TENANT, null);
        const siblingFn = vi.fn(async () => ({
            data: [{ _id: "sibling-unexpected" }],
            metadata: { allowed: true },
        }));
        const siblingPromise = managers.inflightManager.deduplicateOrRun(
            tasksKey,
            siblingFn,
        );

        expect(siblingFn).not.toHaveBeenCalled();
        expect(postCall).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolvePost({
                err: false,
                result: {
                    results: {
                        tasks: { value: [{ _id: "bulk" }], allowed: true },
                    },
                },
            });
            await bulkPending;
        });

        const siblingResult = await siblingPromise;
        expect(siblingResult).toEqual({
            data: [{ _id: "bulk" }],
            metadata: { allowed: true },
        });
        expect(siblingFn).not.toHaveBeenCalled();
    });

    it("on master POST rejection dispatches FETCH_ERROR per planned and the top-level promise resolves cleanly", async () => {
        const managers = makeManagers({
            inflightManager: makeRealishInflightManager(),
        });
        vi.mocked(postCall).mockRejectedValue(new Error("network down"));

        const { result } = mountHook(managers);

        await act(async () => {
            await expect(
                result.current([
                    { category: "tasks" },
                    { category: "projects" },
                ]),
            ).resolves.toBeUndefined();
        });

        const errors = managers.statusManager.dispatch.mock.calls.filter(
            ([, action]) => action.type === "FETCH_ERROR",
        );
        expect(errors).toHaveLength(2);
        for (const [, action] of errors) {
            expect(action.error).toBe("network down");
        }
        expect(managers.cacheManager.setCategoryData).not.toHaveBeenCalled();

        // `deduplicateOrRun`'s `finally` auto-deletes both entries even on
        // failure — the inflight map is empty again.
        const tasksKey = buildCacheKeyPure("tasks", TENANT, null);
        const projectsKey = buildCacheKeyPure("projects", TENANT, null);
        expect(managers.inflightManager.isInflight(tasksKey)).toBe(false);
        expect(managers.inflightManager.isInflight(projectsKey)).toBe(false);
    });

    it("calling bulkFetch twice synchronously with the same payload fires exactly one POST", async () => {
        // Second call is expected to short-circuit via `isInflight` because the first call's
        // entries are registered synchronously via `deduplicateOrRun`'s `map.set` before the
        // await — the cache-write path is not exercised by this test; the integration test at
        // DashboardDataContainer.integration.test.tsx:515 covers the re-render path.
        const managers = makeManagers({
            inflightManager: makeRealishInflightManager(),
        });
        let resolvePost!: (v: unknown) => void;
        vi.mocked(postCall).mockReturnValue(
            new Promise<unknown>((r) => {
                resolvePost = r;
            }),
        );

        const { result } = mountHook(managers);

        let firstPending!: Promise<void>;
        let secondPending!: Promise<void>;
        await act(async () => {
            firstPending = result.current([
                { category: "tasks" },
                { category: "projects" },
            ]);
            secondPending = result.current([
                { category: "tasks" },
                { category: "projects" },
            ]);
        });

        expect(postCall).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolvePost({
                err: false,
                result: {
                    results: {
                        tasks: { value: [{ _id: "t1" }], allowed: true },
                        projects: { value: [{ _id: "p1" }], allowed: true },
                    },
                },
            });
            await firstPending;
            await secondPending;
        });

        expect(postCall).toHaveBeenCalledTimes(1);
    });
});
