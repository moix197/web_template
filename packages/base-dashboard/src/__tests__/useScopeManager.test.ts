import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

// `getCall` is the only symbol useScopeManager imports from `@moix197/base-ui`.
// The real barrel transitively imports `@moix197/validation`, which is not
// resolvable in vitest. Mock here so the module graph stays lean.
vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
}));

import { getCall } from "@moix197/base-ui";
import { useScopeManager } from "../hooks/useScopeManager";
import type { CacheManager } from "../hooks/useCacheManager";
import type { InflightManager } from "../hooks/useInflightManager";
import type { CategoryStatusManager } from "../hooks/useCategoryStatus";

type AnyFn = ReturnType<typeof vi.fn>;

type MockCacheManager = CacheManager & {
    resetOnScopeChange: AnyFn;
};
type MockInflightManager = InflightManager & {
    clearInflight: AnyFn;
};
type MockStatusManager = CategoryStatusManager & {
    resetAll: AnyFn;
};

function makeCacheManager(overrides?: Partial<CacheManager>): MockCacheManager {
    return {
        dataByCategory: {} as Record<string, any>,
        systemDataByCategory: {} as Record<string, any>,
        cacheVersion: 0,
        configObject: {} as Record<string, any>,
        dataByCategoryRef: { current: {} },
        buildCacheKey: vi.fn(),
        setCategoryData: vi.fn(),
        setSystemCategoryData: vi.fn(),
        incrementCacheVersion: vi.fn(),
        setFilteredData: vi.fn(),
        getFilteredData: vi.fn(),
        hasFilteredData: vi.fn(),
        getCachedData: vi.fn(),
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
    return {
        deduplicateOrRun: vi.fn(async (_key, fn) => fn()),
        nextRequestId: vi.fn().mockReturnValue(1),
        isCurrentRequest: vi.fn().mockReturnValue(true),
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

function makeManagers(): Managers {
    return {
        cacheManager: makeCacheManager(),
        inflightManager: makeInflightManager(),
        statusManager: makeStatusManager(),
    };
}

const CATEGORIES = ["tasks", "projects", "users", "tenants"];
const PRESERVE = Object.freeze(["users", "tenants"]);

describe("useScopeManager", () => {
    beforeEach(() => {
        vi.mocked(getCall).mockReset();
    });

    describe("scope-change cleanup", () => {
        it("calls resetOnScopeChange with preserveCategories when scopeKey changes", () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            const { rerender } = renderHook(
                ({ scopeKey }) =>
                    useScopeManager({
                        scopeKey,
                        activeTenantId: "t1",
                        userId: undefined,
                        categoryNames: CATEGORIES,
                        preserveCategories: PRESERVE,
                        cacheManager,
                        inflightManager,
                        statusManager,
                    }),
                { initialProps: { scopeKey: "scope-a" } },
            );
            cacheManager.resetOnScopeChange.mockClear();

            rerender({ scopeKey: "scope-b" });

            expect(cacheManager.resetOnScopeChange).toHaveBeenCalledTimes(1);
            expect(cacheManager.resetOnScopeChange).toHaveBeenCalledWith(
                PRESERVE,
            );
        });

        it("passes the exact preserveCategories array so cacheManager can preserve 'users' and 'tenants'", () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            const preserve = Object.freeze(["users", "tenants"]);
            const { rerender } = renderHook(
                ({ scopeKey }) =>
                    useScopeManager({
                        scopeKey,
                        activeTenantId: "t1",
                        userId: undefined,
                        categoryNames: CATEGORIES,
                        preserveCategories: preserve,
                        cacheManager,
                        inflightManager,
                        statusManager,
                    }),
                { initialProps: { scopeKey: "scope-a" } },
            );
            cacheManager.resetOnScopeChange.mockClear();

            rerender({ scopeKey: "scope-b" });

            expect(cacheManager.resetOnScopeChange).toHaveBeenCalledWith(
                preserve,
            );
            const passed = cacheManager.resetOnScopeChange.mock.calls[0][0];
            expect(passed).toContain("users");
            expect(passed).toContain("tenants");
        });

        it("does not run cleanup on first mount (skips mount-time inflight wipe)", () => {
            // Regression gate for Phase 1b: child effects (e.g. consumer
            // `useEffect([ctx.bulkFetch])` pre-warms) register entries in
            // the inflight map before this parent effect fires. On first
            // mount there is no prior scope to abandon, so cleanup must
            // be a no-op — otherwise it wipes the sibling-registered
            // entries and forces redundant fetches.
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();

            renderHook(() =>
                useScopeManager({
                    scopeKey: "scope-a",
                    activeTenantId: "t1",
                    userId: undefined,
                    categoryNames: CATEGORIES,
                    preserveCategories: PRESERVE,
                    cacheManager,
                    inflightManager,
                    statusManager,
                }),
            );

            expect(inflightManager.clearInflight).not.toHaveBeenCalled();
            expect(cacheManager.resetOnScopeChange).not.toHaveBeenCalled();
            expect(statusManager.resetAll).not.toHaveBeenCalled();
        });

        it("resets activeUserTenant to null on scope change", async () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            vi.mocked(getCall).mockResolvedValue({
                result: { value: [{ _id: "ut1", tenantId: "t1" }] },
            });

            const { result, rerender } = renderHook(
                ({ scopeKey }) =>
                    useScopeManager({
                        scopeKey,
                        activeTenantId: "t1",
                        userId: "u1",
                        categoryNames: CATEGORIES,
                        preserveCategories: PRESERVE,
                        cacheManager,
                        inflightManager,
                        statusManager,
                    }),
                { initialProps: { scopeKey: "scope-a" } },
            );

            await waitFor(() =>
                expect(result.current.activeUserTenant).not.toBeNull(),
            );

            rerender({ scopeKey: "scope-b" });
            expect(result.current.activeUserTenant).toBeNull();
        });

        it("calls inflightManager.clearInflight on scope change", () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            const { rerender } = renderHook(
                ({ scopeKey }) =>
                    useScopeManager({
                        scopeKey,
                        activeTenantId: "t1",
                        userId: undefined,
                        categoryNames: CATEGORIES,
                        preserveCategories: PRESERVE,
                        cacheManager,
                        inflightManager,
                        statusManager,
                    }),
                { initialProps: { scopeKey: "scope-a" } },
            );
            inflightManager.clearInflight.mockClear();

            rerender({ scopeKey: "scope-b" });

            expect(inflightManager.clearInflight).toHaveBeenCalledTimes(1);
        });

        it("resets status on scope change (via statusManager.resetAll)", () => {
            // Phase 4 accepted deviation: resetAll() replaces per-category
            // SCOPE_RESET dispatches — wipes the full status map atomically.
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            const { rerender } = renderHook(
                ({ scopeKey }) =>
                    useScopeManager({
                        scopeKey,
                        activeTenantId: "t1",
                        userId: undefined,
                        categoryNames: CATEGORIES,
                        preserveCategories: PRESERVE,
                        cacheManager,
                        inflightManager,
                        statusManager,
                    }),
                { initialProps: { scopeKey: "scope-a" } },
            );
            statusManager.resetAll.mockClear();

            rerender({ scopeKey: "scope-b" });

            expect(statusManager.resetAll).toHaveBeenCalledTimes(1);
        });

        it("does not run cleanup when scopeKey is undefined", () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            renderHook(() =>
                useScopeManager({
                    scopeKey: undefined,
                    activeTenantId: "t1",
                    userId: undefined,
                    categoryNames: CATEGORIES,
                    preserveCategories: PRESERVE,
                    cacheManager,
                    inflightManager,
                    statusManager,
                }),
            );
            expect(cacheManager.resetOnScopeChange).not.toHaveBeenCalled();
            expect(inflightManager.clearInflight).not.toHaveBeenCalled();
            expect(statusManager.resetAll).not.toHaveBeenCalled();
        });
    });

    describe("activeUserTenant fetch", () => {
        it("fetches activeUserTenant when userId and activeTenantId are set", async () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            const tenant = { _id: "ut1", userId: "u1", tenantId: "t1" };
            vi.mocked(getCall).mockResolvedValue({
                result: { value: [tenant] },
            });

            const { result } = renderHook(() =>
                useScopeManager({
                    scopeKey: "scope-a",
                    activeTenantId: "t1",
                    userId: "u1",
                    categoryNames: CATEGORIES,
                    preserveCategories: PRESERVE,
                    cacheManager,
                    inflightManager,
                    statusManager,
                }),
            );

            await waitFor(() =>
                expect(result.current.activeUserTenant).toEqual(tenant),
            );
            expect(getCall).toHaveBeenCalledWith(
                "/api/getData",
                expect.objectContaining({
                    category: "userTenants",
                    activeTenantId: "t1",
                }),
            );
        });

        it("skips refetch if same userId+activeTenantId combo already fetched", async () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            vi.mocked(getCall).mockResolvedValue({
                result: { value: [{ _id: "ut1" }] },
            });

            const { rerender } = renderHook(
                (props: { userId: string; activeTenantId: string }) =>
                    useScopeManager({
                        scopeKey: "scope-a",
                        activeTenantId: props.activeTenantId,
                        userId: props.userId,
                        categoryNames: CATEGORIES,
                        preserveCategories: PRESERVE,
                        cacheManager,
                        inflightManager,
                        statusManager,
                    }),
                { initialProps: { userId: "u1", activeTenantId: "t1" } },
            );
            await waitFor(() =>
                expect(vi.mocked(getCall)).toHaveBeenCalledTimes(1),
            );

            rerender({ userId: "u1", activeTenantId: "t1" });
            await act(() => Promise.resolve());
            expect(vi.mocked(getCall)).toHaveBeenCalledTimes(1);
        });

        it("refetches when userId changes", async () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            vi.mocked(getCall).mockResolvedValue({
                result: { value: [{ _id: "ut1" }] },
            });

            const { rerender } = renderHook(
                (props: { userId: string; activeTenantId: string }) =>
                    useScopeManager({
                        scopeKey: undefined,
                        activeTenantId: props.activeTenantId,
                        userId: props.userId,
                        categoryNames: CATEGORIES,
                        preserveCategories: PRESERVE,
                        cacheManager,
                        inflightManager,
                        statusManager,
                    }),
                { initialProps: { userId: "u1", activeTenantId: "t1" } },
            );
            await waitFor(() =>
                expect(vi.mocked(getCall)).toHaveBeenCalledTimes(1),
            );

            rerender({ userId: "u2", activeTenantId: "t1" });
            await waitFor(() =>
                expect(vi.mocked(getCall)).toHaveBeenCalledTimes(2),
            );
        });

        it("does not fetch when userId or activeTenantId is missing", async () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();

            renderHook(() =>
                useScopeManager({
                    scopeKey: "scope-a",
                    activeTenantId: undefined,
                    userId: "u1",
                    categoryNames: CATEGORIES,
                    preserveCategories: PRESERVE,
                    cacheManager,
                    inflightManager,
                    statusManager,
                }),
            );
            await act(() => Promise.resolve());
            expect(getCall).not.toHaveBeenCalled();
        });

        it("sets activeUserTenant to null when backend returns empty array", async () => {
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();
            vi.mocked(getCall).mockResolvedValue({
                result: { value: [] },
            });

            const { result } = renderHook(() =>
                useScopeManager({
                    scopeKey: undefined,
                    activeTenantId: "t1",
                    userId: "u1",
                    categoryNames: CATEGORIES,
                    preserveCategories: PRESERVE,
                    cacheManager,
                    inflightManager,
                    statusManager,
                }),
            );

            await waitFor(() => expect(getCall).toHaveBeenCalledTimes(1));
            expect(result.current.activeUserTenant).toBeNull();
        });
    });

    describe("onTenantsReady emitter", () => {
        it("calls onTenantsReady once per scope when tenant data arrives", () => {
            const onTenantsReady = vi.fn();
            const tenants = [{ _id: "tn1" }];
            const cacheManager = makeCacheManager({
                dataByCategory: { tenants },
            });
            const inflightManager = makeInflightManager();
            const statusManager = makeStatusManager();

            renderHook(() =>
                useScopeManager({
                    scopeKey: "scope-a",
                    activeTenantId: "t1",
                    userId: undefined,
                    categoryNames: CATEGORIES,
                    preserveCategories: PRESERVE,
                    cacheManager,
                    inflightManager,
                    statusManager,
                    onTenantsReady,
                }),
            );
            expect(onTenantsReady).toHaveBeenCalledTimes(1);
            expect(onTenantsReady).toHaveBeenCalledWith(tenants, "scope-a");
        });

        it("does not call onTenantsReady again for same scopeKey on rerender", () => {
            const onTenantsReady = vi.fn();
            const tenants = [{ _id: "tn1" }];
            const cacheManager = makeCacheManager({
                dataByCategory: { tenants },
            });
            const inflightManager = makeInflightManager();
            const statusManager = makeStatusManager();

            const { rerender } = renderHook(() =>
                useScopeManager({
                    scopeKey: "scope-a",
                    activeTenantId: "t1",
                    userId: undefined,
                    categoryNames: CATEGORIES,
                    preserveCategories: PRESERVE,
                    cacheManager,
                    inflightManager,
                    statusManager,
                    onTenantsReady,
                }),
            );
            expect(onTenantsReady).toHaveBeenCalledTimes(1);

            rerender();
            expect(onTenantsReady).toHaveBeenCalledTimes(1);
        });

        it("does not call onTenantsReady when tenant data is null", () => {
            const onTenantsReady = vi.fn();
            const cacheManager = makeCacheManager({
                dataByCategory: { tenants: null },
            });
            const inflightManager = makeInflightManager();
            const statusManager = makeStatusManager();

            renderHook(() =>
                useScopeManager({
                    scopeKey: "scope-a",
                    activeTenantId: "t1",
                    userId: undefined,
                    categoryNames: CATEGORIES,
                    preserveCategories: PRESERVE,
                    cacheManager,
                    inflightManager,
                    statusManager,
                    onTenantsReady,
                }),
            );
            expect(onTenantsReady).not.toHaveBeenCalled();
        });
    });

    describe("cross-scope safety", () => {
        it("stale in-flight response after scope change does not write to cache", async () => {
            // Simulate a long-running fetch that resolves AFTER scope has
            // already changed. The scope-change effect must have called
            // clearInflight BEFORE the stale response arrives — Phase 8
            // adds a matching isCurrentRequest() check on the write path.
            // Here we assert the security wiring: clearInflight runs on the
            // scope-change transition, which is the necessary precondition
            // for Phase 8's double-guard to drop the stale write.
            const { cacheManager, inflightManager, statusManager } =
                makeManagers();

            const { rerender } = renderHook(
                ({ scopeKey }) =>
                    useScopeManager({
                        scopeKey,
                        activeTenantId: "t1",
                        userId: undefined,
                        categoryNames: CATEGORIES,
                        preserveCategories: PRESERVE,
                        cacheManager,
                        inflightManager,
                        statusManager,
                    }),
                { initialProps: { scopeKey: "scope-a" } },
            );

            // Capture call order at the scope-change transition.
            const callOrder: string[] = [];
            inflightManager.clearInflight.mockImplementation(() =>
                callOrder.push("clearInflight"),
            );
            cacheManager.resetOnScopeChange.mockImplementation(() =>
                callOrder.push("resetOnScopeChange"),
            );
            statusManager.resetAll.mockImplementation(() =>
                callOrder.push("resetAll"),
            );

            rerender({ scopeKey: "scope-b" });

            expect(callOrder[0]).toBe("clearInflight");
            expect(callOrder).toContain("resetOnScopeChange");
            expect(callOrder).toContain("resetAll");
            // clearInflight must run first so any stale fetch that resolves
            // afterward is already disowned by the inflight manager.
            expect(callOrder.indexOf("clearInflight")).toBeLessThan(
                callOrder.indexOf("resetOnScopeChange"),
            );
        });
    });
});
