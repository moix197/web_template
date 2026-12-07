import { useContext, useEffect } from "react";
import type { ReactNode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

// Mock the `@moix197/base-ui` barrel at module scope — the real barrel
// transitively imports browser-only / server-only modules that do not
// resolve in vitest. We stub the three symbols the provider and its hooks
// actually consume: `getCall` (GET fetches), `postCall` (bulk POST), and
// `mergeObjects` (used by useCacheManager's patch helpers).
vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    postCall: vi.fn(),
    mergeObjects: (a: object | null | undefined, b: object | null | undefined) => ({
        ...(a || {}),
        ...(b || {}),
    }),
}));

import { getCall, postCall } from "@moix197/base-ui";
import {
    DashboardDataContext,
    DashboardDataContainer,
} from "../providers/DashboardDataContextProvider";
import type { DashboardContextValue } from "../providers/DashboardDataContextProvider";
import { useDashboardData } from "../hooks/useDashboardData";
import type { DashboardConfig, FetchResult } from "../types/dashboard.types";
import { makeClientConfig } from "./testConfigs";

const CONFIG: DashboardConfig = {
    categories: ["tasks", "projects", "users", "tenants"].map((name) => ({
        name,
        config: makeClientConfig(name),
    })),
};

type WrapperProps = {
    scopeKey?: string;
    activeTenantId?: string;
    userId?: string;
};

function makeWrapper(overrides: WrapperProps = {}) {
    const props = {
        scopeKey: "scope-1",
        activeTenantId: "t1",
        userId: "u1",
        ...overrides,
    };
    return function Wrapper({ children }: { children: ReactNode }) {
        return (
            <DashboardDataContainer
                config={CONFIG}
                scopeKey={props.scopeKey}
                activeTenantId={props.activeTenantId}
                userId={props.userId}
                preserveCategories={["users", "tenants"]}
                preloadSystemCategories={[]}
            >
                {children}
            </DashboardDataContainer>
        );
    };
}

function useCtx(): DashboardContextValue {
    const ctx = useContext(DashboardDataContext);
    return ctx as DashboardContextValue;
}

function mockGetCallDefault() {
    // Default behavior: empty successful responses. Individual tests override
    // with `mockResolvedValueOnce` / per-url branches.
    vi.mocked(getCall).mockImplementation(async (url: string) => {
        if (url === "/api/global/data") return { result: { value: [] } };
        if (url === "/api/getData")
            return { result: { value: [], allowed: true } };
        if (url === "/api/getAssignedItems")
            return { result: { value: [], allowed: true } };
        return { result: { value: [], allowed: true } };
    });
}

describe("DashboardDataContainer (integration)", () => {
    beforeEach(() => {
        vi.mocked(getCall).mockReset();
        vi.mocked(postCall).mockReset();
        mockGetCallDefault();
    });

    it("exposes all expected context keys matching CONTEXT_SHAPE_SNAPSHOT", async () => {
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        await act(async () => {});
        const ctx = result.current;
        expect(ctx).toBeDefined();
        expect(ctx).toHaveProperty("system");
        expect(ctx).toHaveProperty("config");
        expect(typeof ctx.isLoading).toBe("boolean");
        expect(typeof ctx.cacheVersion).toBe("number");
        expect(ctx).toHaveProperty("activeTenantId");
        expect(ctx.activeTenantId).toBe("t1");
        expect(ctx).toHaveProperty("activeUserTenant");
        expect(typeof ctx.getAllItems).toBe("function");
        expect(typeof ctx.getSystemItems).toBe("function");
        expect(typeof ctx.getAssignedItems).toBe("function");
        expect(typeof ctx.getCachedData).toBe("function");
        expect(typeof ctx.updateFrontData).toBe("function");
        expect(typeof ctx.attachItemToFrontData).toBe("function");
        expect(typeof ctx.removeItemFromFrontData).toBe("function");
        expect(typeof ctx.clearCategoryCache).toBe("function");
        expect(typeof ctx.getCategoryStatus).toBe("function");
        expect(typeof ctx.bulkFetch).toBe("function");
    });

    it("getAllItems fetches and caches data", async () => {
        vi.mocked(getCall).mockImplementation(async (url: string) => {
            if (url === "/api/getData") {
                return {
                    result: { value: [{ _id: "1", title: "A" }], allowed: true },
                };
            }
            return { result: { value: [] } };
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        let out: FetchResult | undefined;
        await act(async () => {
            out = await result.current.getAllItems("tasks");
        });
        expect(out?.data).toEqual([{ _id: "1", title: "A" }]);
        expect(getCall).toHaveBeenCalledWith(
            "/api/getData",
            expect.objectContaining({ category: "tasks", activeTenantId: "t1" }),
        );
        // Cache populated: next read via getCachedData returns the value.
        expect(result.current.getCachedData("tasks")).toEqual([
            { _id: "1", title: "A" },
        ]);
    });

    it("getAllItems returns cached data on second call (getCall called once)", async () => {
        vi.mocked(getCall).mockImplementation(async (url: string) => {
            if (url === "/api/getData") {
                return { result: { value: [{ _id: "1" }], allowed: true } };
            }
            return { result: { value: [] } };
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        await act(async () => {
            await result.current.getAllItems("tasks");
        });
        vi.mocked(getCall).mockClear();
        let second: FetchResult | undefined;
        await act(async () => {
            second = await result.current.getAllItems("tasks");
        });
        expect(getCall).not.toHaveBeenCalled();
        expect(second?.data).toEqual([{ _id: "1" }]);
    });

    it("system.* categories route through getSystemItems (/api/global/data)", async () => {
        vi.mocked(getCall).mockImplementation(async (url: string) => {
            if (url === "/api/global/data") {
                return { result: { value: [{ _id: "p1" }] } };
            }
            return { result: { value: [], allowed: true } };
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        let out: FetchResult | undefined;
        await act(async () => {
            out = await result.current.getAllItems("system.plans");
        });
        expect(out?.data).toEqual([{ _id: "p1" }]);
        expect(getCall).toHaveBeenCalledWith(
            "/api/global/data",
            expect.objectContaining({ category: "plans" }),
        );
    });

    it("getCategoryStatus('system.plans') transitions idle → loading → success across a system fetch", async () => {
        let resolve!: (v: unknown) => void;
        vi.mocked(getCall).mockImplementation((url: string) => {
            if (url === "/api/global/data") {
                return new Promise<unknown>((r) => {
                    resolve = r;
                });
            }
            return Promise.resolve({ result: { value: [], allowed: true } });
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        // System status keys are unscoped — the consumer reads "system.plans".
        const systemKey = "system.plans";
        expect(result.current.getCategoryStatus(systemKey).phase).toBe("idle");
        let pending!: Promise<FetchResult | undefined>;
        await act(async () => {
            pending = result.current.getAllItems("system.plans");
        });
        await waitFor(() => {
            expect(result.current.getCategoryStatus(systemKey).phase).toBe(
                "loading",
            );
        });
        await act(async () => {
            resolve({ result: { value: [{ _id: "p1" }] } });
            await pending;
        });
        await waitFor(() => {
            expect(result.current.getCategoryStatus(systemKey).phase).toBe(
                "success",
            );
        });
    });

    it("getCategoryStatus('system.plans') transitions idle → loading → error when getCall resolves {err}", async () => {
        let resolve!: (v: unknown) => void;
        vi.mocked(getCall).mockImplementation((url: string) => {
            if (url === "/api/global/data") {
                return new Promise<unknown>((r) => {
                    resolve = r;
                });
            }
            return Promise.resolve({ result: { value: [], allowed: true } });
        });
        const errSpy = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        const systemKey = "system.plans";
        expect(result.current.getCategoryStatus(systemKey).phase).toBe("idle");
        let pending!: Promise<FetchResult | undefined>;
        await act(async () => {
            pending = result.current.getAllItems("system.plans");
        });
        await waitFor(() => {
            expect(result.current.getCategoryStatus(systemKey).phase).toBe(
                "loading",
            );
        });
        await act(async () => {
            resolve({ err: { message: "global data failed" } });
            await pending;
        });
        await waitFor(() => {
            expect(result.current.getCategoryStatus(systemKey).phase).toBe(
                "error",
            );
        });
        errSpy.mockRestore();
    });

    it("updateFrontData patches item in context cache", async () => {
        vi.mocked(getCall).mockImplementation(async (url: string) => {
            if (url === "/api/getData") {
                return {
                    result: {
                        value: [{ _id: "1", title: "A" }],
                        allowed: true,
                    },
                };
            }
            return { result: { value: [] } };
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        await act(async () => {
            await result.current.getAllItems("tasks");
        });
        act(() => {
            result.current.updateFrontData(
                "tasks",
                "1",
                { title: "A updated" },
                false,
            );
        });
        const cached = result.current.getCachedData("tasks");
        expect(cached?.[0]?.title).toBe("A updated");
    });

    it("attachItemToFrontData prepends new item", async () => {
        vi.mocked(getCall).mockImplementation(async (url: string) => {
            if (url === "/api/getData") {
                return {
                    result: {
                        value: [{ _id: "1", title: "A" }],
                        allowed: true,
                    },
                };
            }
            return { result: { value: [] } };
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        await act(async () => {
            await result.current.getAllItems("tasks");
        });
        act(() => {
            result.current.attachItemToFrontData(
                "tasks",
                "2",
                { title: "B" },
                false,
            );
        });
        const cached = result.current.getCachedData("tasks");
        expect(cached?.[0]?._id).toBe("2");
        expect(cached?.[1]?._id).toBe("1");
    });

    it("removeItemFromFrontData removes item from cache", async () => {
        vi.mocked(getCall).mockImplementation(async (url: string) => {
            if (url === "/api/getData") {
                return {
                    result: {
                        value: [
                            { _id: "1", title: "A" },
                            { _id: "2", title: "B" },
                        ],
                        allowed: true,
                    },
                };
            }
            return { result: { value: [] } };
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        await act(async () => {
            await result.current.getAllItems("tasks");
        });
        act(() => {
            result.current.removeItemFromFrontData("tasks", "1", false);
        });
        const cached = result.current.getCachedData("tasks");
        expect(cached).toEqual([{ _id: "2", title: "B" }]);
    });

    it("scope change clears non-preserved categories", async () => {
        vi.mocked(getCall).mockImplementation(async (url: string) => {
            if (url === "/api/getData") {
                return {
                    result: {
                        value: [{ _id: "1" }],
                        allowed: true,
                    },
                };
            }
            return { result: { value: [] } };
        });
        let scope = "scope-1";
        const { result, rerender } = renderHook(() => useCtx(), {
            wrapper: ({ children }: { children: ReactNode }) => (
                <DashboardDataContainer
                    config={CONFIG}
                    scopeKey={scope}
                    activeTenantId="t1"
                    userId="u1"
                    preserveCategories={["users", "tenants"]}
                    preloadSystemCategories={[]}
                >
                    {children}
                </DashboardDataContainer>
            ),
        });
        await act(async () => {
            await result.current.getAllItems("tasks");
        });
        expect(result.current.getCachedData("tasks")).toEqual([{ _id: "1" }]);
        // Switch scope — non-preserved "tasks" should be cleared.
        scope = "scope-2";
        rerender();
        await waitFor(() => {
            expect(result.current.getCachedData("tasks")).toBeNull();
        });
    });

    it("getCategoryStatus transitions idle → loading → success", async () => {
        let resolve!: (v: unknown) => void;
        vi.mocked(getCall).mockImplementation((url: string) => {
            if (url === "/api/getData") {
                return new Promise<unknown>((r) => {
                    resolve = r;
                });
            }
            return Promise.resolve({ result: { value: [] } });
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        // Matches the format produced by buildCacheKey(category, tenantId,
        // null-filters): `<category>::<tenantId>::none`.
        const unknownKey = "tasks::t1::none";
        // Initial: idle
        expect(result.current.getCategoryStatus(unknownKey).phase).toBe("idle");
        // Start fetch but don't resolve yet
        let pending!: Promise<FetchResult | undefined>;
        await act(async () => {
            pending = result.current.getAllItems("tasks");
        });
        await waitFor(() => {
            expect(result.current.getCategoryStatus(unknownKey).phase).toBe(
                "loading",
            );
        });
        expect(result.current.isLoading).toBe(true);
        // Resolve
        await act(async () => {
            resolve({ result: { value: [{ _id: "1" }], allowed: true } });
            await pending;
        });
        await waitFor(() => {
            expect(result.current.getCategoryStatus(unknownKey).phase).toBe(
                "success",
            );
        });
        expect(result.current.isLoading).toBe(false);
    });

    it("concurrent requests for different categories don't interfere", async () => {
        let resolveTasks!: (v: unknown) => void;
        let resolveProjects!: (v: unknown) => void;
        vi.mocked(getCall).mockImplementation((url: string, params?: Record<string, unknown> | null) => {
            if (url === "/api/getData" && params?.category === "tasks") {
                return new Promise<unknown>((r) => {
                    resolveTasks = r;
                });
            }
            if (url === "/api/getData" && params?.category === "projects") {
                return new Promise<unknown>((r) => {
                    resolveProjects = r;
                });
            }
            return Promise.resolve({ result: { value: [] } });
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        let p1!: Promise<FetchResult | undefined>;
        let p2!: Promise<FetchResult | undefined>;
        await act(async () => {
            p1 = result.current.getAllItems("tasks");
            p2 = result.current.getAllItems("projects");
        });
        await waitFor(() => {
            expect(result.current.isLoading).toBe(true);
        });
        await act(async () => {
            resolveTasks({
                result: { value: [{ _id: "t1" }], allowed: true },
            });
            await p1;
        });
        // tasks resolved but projects still loading — isLoading must remain true.
        expect(result.current.isLoading).toBe(true);
        expect(result.current.getCachedData("tasks")).toEqual([{ _id: "t1" }]);
        await act(async () => {
            resolveProjects({
                result: { value: [{ _id: "p1" }], allowed: true },
            });
            await p2;
        });
        expect(result.current.isLoading).toBe(false);
        expect(result.current.getCachedData("projects")).toEqual([
            { _id: "p1" },
        ]);
    });

    // Plan scenario 12 ("stale FETCH_SUCCESS after INVALIDATE") is covered at
    // the reducer level by `useCategoryStatus.test.ts` → "stale FETCH_SUCCESS
    // after INVALIDATE is dropped" (L271). `INVALIDATE` is only dispatchable
    // via `statusManager.dispatch`, which is not on the context value — so
    // there is no public integration-level trigger for it. The scope-change
    // case below exercises Guard 2 end-to-end, which is the same cache-write
    // code path that Guard 1's INVALIDATE branch protects.
    it("stale response after scope change does NOT write to new-scope cache (double-guard)", async () => {
        // First request for scope-1 is in flight; scope switches to scope-2
        // before the response returns. The supersede check in runGetAllFetch
        // must drop the write so the new scope's cache is not polluted.
        let resolveFirst!: (v: unknown) => void;
        let callCount = 0;
        vi.mocked(getCall).mockImplementation((url: string) => {
            if (url !== "/api/getData") return Promise.resolve({ result: { value: [] } });
            callCount += 1;
            if (callCount === 1) {
                return new Promise<unknown>((r) => {
                    resolveFirst = r;
                });
            }
            return Promise.resolve({ result: { value: [], allowed: true } });
        });
        let scope = "scope-1";
        const { result, rerender } = renderHook(() => useCtx(), {
            wrapper: ({ children }: { children: ReactNode }) => (
                <DashboardDataContainer
                    config={CONFIG}
                    scopeKey={scope}
                    activeTenantId="t1"
                    userId="u1"
                    preserveCategories={["users", "tenants"]}
                    preloadSystemCategories={[]}
                >
                    {children}
                </DashboardDataContainer>
            ),
        });
        let pending!: Promise<FetchResult | undefined>;
        await act(async () => {
            pending = result.current.getAllItems("tasks");
        });
        // Switch scope mid-flight
        scope = "scope-2";
        rerender();
        await waitFor(() => {
            // scope switch runs cleanup → cache reset to null
            expect(result.current.getCachedData("tasks")).toBeNull();
        });
        // Resolve the stale scope-1 response
        await act(async () => {
            resolveFirst({
                result: { value: [{ _id: "old" }], allowed: true },
            });
            await pending;
        });
        // The stale write must have been dropped — new-scope cache untouched.
        expect(result.current.getCachedData("tasks")).toBeNull();
    });

    it("clearCategoryCache empties cache and allows immediate refetch", async () => {
        // Filter by params?.category so the scope-manager's `userTenants`
        // fetch on mount doesn't consume one of our sequential values.
        let tasksCallCount = 0;
        vi.mocked(getCall).mockImplementation(
            async (url: string, params?: Record<string, unknown> | null) => {
                if (url !== "/api/getData" || params?.category !== "tasks") {
                    return { result: { value: [], allowed: true } };
                }
                tasksCallCount += 1;
                return {
                    result: {
                        value: [{ _id: String(tasksCallCount) }],
                        allowed: true,
                    },
                };
            },
        );
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        await act(async () => {
            await result.current.getAllItems("tasks");
        });
        expect(result.current.getCachedData("tasks")).toEqual([{ _id: "1" }]);
        act(() => {
            result.current.clearCategoryCache("tasks");
        });
        expect(result.current.getCachedData("tasks")).toBeNull();
        let out: FetchResult | undefined;
        await act(async () => {
            out = await result.current.getAllItems("tasks");
        });
        expect(out?.data).toEqual([{ _id: "2" }]);
    });

    it("bulkFetch is additive and callable on the context", async () => {
        vi.mocked(postCall).mockResolvedValueOnce({
            result: { results: {} },
        });
        const { result } = renderHook(() => useCtx(), {
            wrapper: makeWrapper(),
        });
        await act(async () => {
            await result.current.bulkFetch([
                { category: "tasks", filters: { status: "open" } },
            ]);
        });
        expect(postCall).toHaveBeenCalledWith(
            "/api/getBulkData",
            expect.objectContaining({ activeTenantId: "t1" }),
        );
    });

    it("bulkFetch + sibling useDashboardData in same commit fires one POST and zero GETs for pre-warmed categories", async () => {
        vi.mocked(postCall).mockResolvedValue({
            result: {
                results: {
                    tasks: { value: [{ _id: "t1" }], allowed: true },
                    projects: { value: [{ _id: "p1" }], allowed: true },
                },
            },
        });
        const setTasks = vi.fn();

        function useBulkAndSibling() {
            const ctx = useCtx();
            useEffect(() => {
                ctx.bulkFetch([
                    { category: "tasks" },
                    { category: "projects" },
                ]);
            }, [ctx.bulkFetch]);
            useDashboardData("tasks", setTasks);
            return ctx;
        }

        const { result } = renderHook(() => useBulkAndSibling(), {
            wrapper: makeWrapper(),
        });

        await waitFor(() => {
            expect(setTasks).toHaveBeenCalledWith([{ _id: "t1" }]);
        });

        expect(postCall).toHaveBeenCalledTimes(1);
        expect(postCall).toHaveBeenCalledWith(
            "/api/getBulkData",
            expect.objectContaining({ activeTenantId: "t1" }),
        );

        // Sibling `useDashboardData("tasks", ...)` dedups against the bulk's
        // inflight-map entry — no `/api/getData` call is fired for `tasks` or
        // `projects` (the only GETs on this render come from the
        // scope-manager's internal `userTenants` fetch, which is unrelated).
        const dataGetCallsForPrewarmed = vi
            .mocked(getCall)
            .mock.calls.filter(
                ([url, params]) =>
                    url === "/api/getData" &&
                    (params?.category === "tasks" ||
                        params?.category === "projects"),
            );
        expect(dataGetCallsForPrewarmed).toHaveLength(0);

        // Cache populated for both pre-warmed categories.
        expect(result.current.getCachedData("tasks")).toEqual([{ _id: "t1" }]);
        expect(result.current.getCachedData("projects")).toEqual([
            { _id: "p1" },
        ]);
    });
});
