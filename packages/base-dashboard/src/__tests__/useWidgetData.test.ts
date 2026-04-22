import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

// Mock `@moix197/base-ui` for the same reason as useCategoryStatus.test.ts:
// the real barrel transitively imports modules that don't resolve in vitest.
vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    postCall: vi.fn(),
    mergeObjects: (a: any, b: any) => ({ ...(a || {}), ...(b || {}) }),
}));

import { useWidgetData } from "../hooks/useWidgetData";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import type { DashboardContextValue } from "../providers/DashboardDataContextProvider";
import type { CategoryStatus } from "../types/status.types";
import { buildCacheKey } from "../utils/cacheKeys";

const TENANT_ID = "t1";

type CtxOverrides = Partial<DashboardContextValue> & {
    [category: string]: any;
};

function makeCtx(overrides: CtxOverrides = {}): DashboardContextValue {
    return {
        system: {},
        config: {},
        isLoading: false,
        cacheVersion: 0,
        // Phase 2 amendment: `useWidgetData` now reads `activeTenantId`
        // directly (was `activeUserTenant.tenantId._id`). Fixture keeps
        // both so other consumers rendered under the same wrapper observe
        // the same values they would in production.
        activeTenantId: TENANT_ID,
        activeUserTenant: { tenantId: { _id: TENANT_ID } },
        getAllItems: vi.fn().mockResolvedValue({
            data: undefined,
            metadata: { allowed: true },
        }),
        getSystemItems: vi.fn(),
        getAssignedItems: vi.fn(),
        getCachedData: vi.fn(),
        updateFrontData: vi.fn(),
        attachItemToFrontData: vi.fn(),
        removeItemFromFrontData: vi.fn(),
        clearCategoryCache: vi.fn(),
        getCategoryStatus: vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        ),
        bulkFetch: vi.fn(),
        ...overrides,
    } as unknown as DashboardContextValue;
}

function wrapperFor(ctx: DashboardContextValue) {
    return function Wrapper({ children }: { children: ReactNode }) {
        return createElement(
            DashboardDataContext.Provider,
            { value: ctx },
            children,
        );
    };
}

describe("useWidgetData", () => {
    it("returns loading initially", () => {
        const ctx = makeCtx();
        const { result } = renderHook(() => useWidgetData("tasks"), {
            wrapper: wrapperFor(ctx),
        });
        expect(result.current).toEqual({ status: "loading" });
    });

    it("returns loaded when data array is non-empty", async () => {
        const items = [{ _id: "i1" }, { _id: "i2" }];
        const ctx = makeCtx({ tasks: items });
        const { result } = renderHook(() => useWidgetData("tasks"), {
            wrapper: wrapperFor(ctx),
        });
        await act(async () => {});
        expect(result.current).toEqual({ status: "loaded", data: items });
    });

    it("returns empty when data array is empty", async () => {
        const ctx = makeCtx({ tasks: [] });
        const { result } = renderHook(() => useWidgetData("tasks"), {
            wrapper: wrapperFor(ctx),
        });
        await act(async () => {});
        expect(result.current).toEqual({ status: "empty" });
    });

    it("returns error when getCategoryStatus phase is error", async () => {
        const errorStatus: CategoryStatus = {
            phase: "error",
            error: "Network error",
            failedAt: 1000,
        };
        const ctx = makeCtx({
            getCategoryStatus: vi.fn(
                (_key: string): CategoryStatus => errorStatus,
            ),
        });
        const { result } = renderHook(() => useWidgetData("tasks"), {
            wrapper: wrapperFor(ctx),
        });
        await act(async () => {});
        expect(result.current).toEqual({
            status: "error",
            error: "Network error",
        });
    });

    it("error branch fires from useEffect even when handleData was never called", async () => {
        const errorStatus: CategoryStatus = {
            phase: "error",
            error: "boom",
            failedAt: 2000,
        };
        const getAllItems = vi
            .fn()
            .mockResolvedValue({ data: undefined, metadata: { allowed: true } });
        const ctx = makeCtx({
            // `ctx.tasks` unset — `handleData` is never invoked with data.
            getAllItems,
            getCategoryStatus: vi.fn(
                (_key: string): CategoryStatus => errorStatus,
            ),
        });
        const { result } = renderHook(() => useWidgetData("tasks"), {
            wrapper: wrapperFor(ctx),
        });
        await act(async () => {});
        expect(result.current).toEqual({ status: "error", error: "boom" });
    });

    it("does not flicker to loading when data arrives after loaded state (websocket reconnect guard)", async () => {
        const items = [{ _id: "i1" }];
        // `ctx.tasks` starts populated so the hook transitions to loaded.
        // Then simulate a websocket reconnection by re-rendering with ctx
        // whose ctx.tasks is briefly null — handleData must preserve the
        // loaded state, not flip back to loading.
        let tasks: any = items;
        function Wrapper({ children }: { children: ReactNode }) {
            const ctx = makeCtx({ tasks });
            return createElement(
                DashboardDataContext.Provider,
                { value: ctx },
                children,
            );
        }
        const { result, rerender } = renderHook(
            () => useWidgetData("tasks"),
            { wrapper: Wrapper },
        );
        await act(async () => {});
        expect(result.current).toEqual({ status: "loaded", data: items });
        tasks = null;
        rerender();
        await act(async () => {});
        expect(result.current).toEqual({ status: "loaded", data: items });
    });

    it("does not transition to error when filters ref changes but values stay the same and phase is not error", async () => {
        const getCategoryStatus = vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        );
        const ctx = makeCtx({ getCategoryStatus });
        const { result, rerender } = renderHook(
            ({ filters }: { filters: Record<string, any> }) =>
                useWidgetData("tasks", filters),
            {
                wrapper: wrapperFor(ctx),
                initialProps: { filters: { status: "pending" } },
            },
        );
        await act(async () => {});
        expect(result.current).toEqual({ status: "loading" });
        // Re-render with a new object literal that has identical values.
        // buildCacheKey normalises key-order, so errorMessage stays null and
        // the widget state must not drift to error.
        rerender({ filters: { status: "pending" } });
        await act(async () => {});
        expect(result.current).toEqual({ status: "loading" });
    });

    it("picks up error when phase flips AFTER mount with a stable getCategoryStatus", async () => {
        // Mirrors production: getCategoryStatus is a stable useCallback that
        // reads from a Map whose contents change asynchronously. The hook
        // must re-render and observe the new phase, not be pinned to the
        // mount-time snapshot.
        let currentStatus: CategoryStatus = { phase: "idle" };
        const getCategoryStatus = vi.fn(
            (_key: string): CategoryStatus => currentStatus,
        );
        const ctx = makeCtx({ getCategoryStatus });
        const { result, rerender } = renderHook(() => useWidgetData("tasks"), {
            wrapper: wrapperFor(ctx),
        });
        await act(async () => {});
        expect(result.current).toEqual({ status: "loading" });

        // Simulate a FETCH_ERROR dispatch after mount — the status ref flips
        // but the ctx object, getCategoryStatus identity, and activeUserTenant
        // all stay the same.
        currentStatus = { phase: "error", error: "boom", failedAt: 1 };
        rerender();
        await act(async () => {});
        expect(result.current).toEqual({ status: "error", error: "boom" });
    });

    it("error effect queries getCategoryStatus with the same key buildCacheKey produces for (category, tenantId, filters)", () => {
        const getCategoryStatus = vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        );
        const ctx = makeCtx({ getCategoryStatus });
        const filters = { userId: "u1" };
        renderHook(() => useWidgetData("tasks", filters), {
            wrapper: wrapperFor(ctx),
        });
        const expectedKey = buildCacheKey("tasks", TENANT_ID, filters);
        expect(getCategoryStatus).toHaveBeenCalledWith(expectedKey);
    });
});
