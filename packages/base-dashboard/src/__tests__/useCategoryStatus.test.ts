import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

// Mock the `@moix197/base-ui` barrel at module scope — importing the
// DashboardDataContext module transitively loads provider hooks that import
// `getCall`/`postCall`/`mergeObjects` from base-ui, whose own barrel pulls
// in UI components that do not resolve in vitest (e.g. BasicForm →
// @moix197/validation).
vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    postCall: vi.fn(),
    mergeObjects: (a: object | null | undefined, b: object | null | undefined) => ({
        ...(a || {}),
        ...(b || {}),
    }),
}));

import {
    getNextState,
    useCategoryStatus,
    useCategoryStatusManager,
} from "../hooks/useCategoryStatus";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import type { DashboardContextValue } from "../providers/DashboardDataContextProvider";
import { buildCacheKey } from "../utils/cacheKeys";
import type { CategoryStatus } from "../types/status.types";
import { makeContextValue } from "./testContext";

describe("getNextState", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 3, 17, 12, 0, 0));
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("idle -> loading on FETCH_START", () => {
        const result = getNextState(
            { phase: "idle" },
            { type: "FETCH_START", reqId: "r1" },
        );
        expect(result).toEqual({
            phase: "loading",
            startedAt: Date.now(),
            reqId: "r1",
        });
    });

    it("loading -> success on FETCH_SUCCESS with matching reqId", () => {
        const state: CategoryStatus = {
            phase: "loading",
            startedAt: 1000,
            reqId: "r1",
        };
        const result = getNextState(state, {
            type: "FETCH_SUCCESS",
            reqId: "r1",
        });
        expect(result).toEqual({
            phase: "success",
            updatedAt: Date.now(),
        });
    });

    it("loading -> error on FETCH_ERROR with matching reqId", () => {
        const state: CategoryStatus = {
            phase: "loading",
            startedAt: 1000,
            reqId: "r1",
        };
        const result = getNextState(state, {
            type: "FETCH_ERROR",
            reqId: "r1",
            error: "Network error",
        });
        expect(result).toEqual({
            phase: "error",
            error: "Network error",
            failedAt: Date.now(),
        });
    });

    it("returns null for FETCH_SUCCESS with stale reqId", () => {
        const state: CategoryStatus = {
            phase: "loading",
            startedAt: 1000,
            reqId: "r1",
        };
        expect(
            getNextState(state, { type: "FETCH_SUCCESS", reqId: "r2" }),
        ).toBeNull();
    });

    it("returns null for FETCH_ERROR with stale reqId", () => {
        const state: CategoryStatus = {
            phase: "loading",
            startedAt: 1000,
            reqId: "r1",
        };
        expect(
            getNextState(state, {
                type: "FETCH_ERROR",
                reqId: "r2",
                error: "boom",
            }),
        ).toBeNull();
    });

    it("returns null for FETCH_SUCCESS when phase is invalidated", () => {
        const state: CategoryStatus = { phase: "invalidated" };
        expect(
            getNextState(state, { type: "FETCH_SUCCESS", reqId: "r1" }),
        ).toBeNull();
    });

    it("returns null for FETCH_SUCCESS when phase is idle (never started)", () => {
        expect(
            getNextState(
                { phase: "idle" },
                { type: "FETCH_SUCCESS", reqId: "r1" },
            ),
        ).toBeNull();
    });

    it("success -> loading on FETCH_START (refetch)", () => {
        const state: CategoryStatus = { phase: "success", updatedAt: 500 };
        const result = getNextState(state, {
            type: "FETCH_START",
            reqId: "r2",
        });
        expect(result).toEqual({
            phase: "loading",
            startedAt: Date.now(),
            reqId: "r2",
        });
    });

    it("error -> loading on FETCH_START (retry)", () => {
        const state: CategoryStatus = {
            phase: "error",
            error: "x",
            failedAt: 1,
        };
        const result = getNextState(state, {
            type: "FETCH_START",
            reqId: "r3",
        });
        expect(result).toEqual({
            phase: "loading",
            startedAt: Date.now(),
            reqId: "r3",
        });
    });

    it("invalidated -> loading on FETCH_START (post-invalidate refetch)", () => {
        const state: CategoryStatus = { phase: "invalidated" };
        const result = getNextState(state, {
            type: "FETCH_START",
            reqId: "r4",
        });
        expect(result).toEqual({
            phase: "loading",
            startedAt: Date.now(),
            reqId: "r4",
        });
    });

    it("loading -> invalidated on INVALIDATE", () => {
        const state: CategoryStatus = {
            phase: "loading",
            startedAt: 1,
            reqId: "r1",
        };
        expect(getNextState(state, { type: "INVALIDATE" })).toEqual({
            phase: "invalidated",
        });
    });

    it("success -> invalidated on INVALIDATE", () => {
        const state: CategoryStatus = { phase: "success", updatedAt: 1 };
        expect(getNextState(state, { type: "INVALIDATE" })).toEqual({
            phase: "invalidated",
        });
    });

    it("idle -> invalidated on INVALIDATE", () => {
        expect(
            getNextState({ phase: "idle" }, { type: "INVALIDATE" }),
        ).toEqual({ phase: "invalidated" });
    });

    it("INVALIDATE on already-invalidated is a no-op", () => {
        expect(
            getNextState(
                { phase: "invalidated" },
                { type: "INVALIDATE" },
            ),
        ).toBeNull();
    });

    it("any -> idle on SCOPE_RESET", () => {
        const states: CategoryStatus[] = [
            { phase: "idle" },
            { phase: "loading", startedAt: 1, reqId: "r" },
            { phase: "success", updatedAt: 1 },
            { phase: "error", error: "x", failedAt: 1 },
            { phase: "invalidated" },
        ];
        for (const s of states) {
            expect(getNextState(s, { type: "SCOPE_RESET" })).toEqual({
                phase: "idle",
            });
        }
    });
});

describe("useCategoryStatusManager", () => {
    it("getStatus returns idle for unknown keys", () => {
        const { result } = renderHook(() => useCategoryStatusManager());
        expect(result.current.getStatus("missing")).toEqual({ phase: "idle" });
    });

    it("dispatch transitions state and getStatus reflects it", () => {
        const { result } = renderHook(() => useCategoryStatusManager());
        act(() => {
            result.current.dispatch("tasks", {
                type: "FETCH_START",
                reqId: "r1",
            });
        });
        expect(result.current.getStatus("tasks").phase).toBe("loading");
    });

    it("isAnyLoading returns true when at least one category is loading", () => {
        const { result } = renderHook(() => useCategoryStatusManager());
        act(() => {
            result.current.dispatch("tasks", {
                type: "FETCH_START",
                reqId: "r1",
            });
            result.current.dispatch("projects", {
                type: "FETCH_START",
                reqId: "r2",
            });
            result.current.dispatch("projects", {
                type: "FETCH_SUCCESS",
                reqId: "r2",
            });
        });
        expect(result.current.isAnyLoading()).toBe(true);
    });

    it("isAnyLoading returns false when all categories are success/error/idle/invalidated", () => {
        const { result } = renderHook(() => useCategoryStatusManager());
        act(() => {
            result.current.dispatch("tasks", {
                type: "FETCH_START",
                reqId: "r1",
            });
            result.current.dispatch("tasks", {
                type: "FETCH_SUCCESS",
                reqId: "r1",
            });
            result.current.dispatch("projects", {
                type: "FETCH_START",
                reqId: "r2",
            });
            result.current.dispatch("projects", {
                type: "FETCH_ERROR",
                reqId: "r2",
                error: "x",
            });
            result.current.dispatch("users", { type: "INVALIDATE" });
        });
        expect(result.current.isAnyLoading()).toBe(false);
    });

    it("dispatch with invalid transition is a no-op (state unchanged)", () => {
        const { result } = renderHook(() => useCategoryStatusManager());
        act(() => {
            result.current.dispatch("tasks", {
                type: "FETCH_SUCCESS",
                reqId: "r1",
            });
        });
        // `FETCH_SUCCESS` from `idle` is invalid — state must remain idle
        expect(result.current.getStatus("tasks")).toEqual({ phase: "idle" });
    });

    it("stale FETCH_SUCCESS after INVALIDATE is dropped", () => {
        const { result } = renderHook(() => useCategoryStatusManager());
        act(() => {
            result.current.dispatch("tasks", {
                type: "FETCH_START",
                reqId: "r1",
            });
            result.current.dispatch("tasks", { type: "INVALIDATE" });
            // Stale response arrives after invalidation
            result.current.dispatch("tasks", {
                type: "FETCH_SUCCESS",
                reqId: "r1",
            });
        });
        expect(result.current.getStatus("tasks")).toEqual({
            phase: "invalidated",
        });
    });

    // Reducer-contract regression (Phase 2 ordering guard): SUCCESS/ERROR are
    // ONLY applied when the current phase is `loading` AND the action reqId
    // matches the loading reqId. This is exactly why `fetchSystemCategory`
    // MUST dispatch FETCH_START (which sets phase=loading + reqId) BEFORE the
    // terminal SUCCESS/ERROR — otherwise the terminal action is silently
    // dropped and the phase strands.
    describe("SUCCESS/ERROR ordering guard (reqId + loading-phase contract)", () => {
        it("FETCH_SUCCESS without a preceding FETCH_START is a no-op (stays idle)", () => {
            const { result } = renderHook(() => useCategoryStatusManager());
            act(() => {
                result.current.dispatch("system.plans", {
                    type: "FETCH_SUCCESS",
                    reqId: "1",
                });
            });
            expect(result.current.getStatus("system.plans")).toEqual({
                phase: "idle",
            });
        });

        it("FETCH_START then FETCH_SUCCESS with the SAME reqId resolves to success", () => {
            const { result } = renderHook(() => useCategoryStatusManager());
            act(() => {
                result.current.dispatch("system.plans", {
                    type: "FETCH_START",
                    reqId: "1",
                });
                result.current.dispatch("system.plans", {
                    type: "FETCH_SUCCESS",
                    reqId: "1",
                });
            });
            expect(result.current.getStatus("system.plans").phase).toBe(
                "success",
            );
        });

        it("FETCH_SUCCESS with a mismatched reqId is dropped — phase stays loading", () => {
            const { result } = renderHook(() => useCategoryStatusManager());
            act(() => {
                result.current.dispatch("system.plans", {
                    type: "FETCH_START",
                    reqId: "1",
                });
                // Stale terminal action from a superseded request.
                result.current.dispatch("system.plans", {
                    type: "FETCH_SUCCESS",
                    reqId: "0",
                });
            });
            expect(result.current.getStatus("system.plans").phase).toBe(
                "loading",
            );
        });

        it("FETCH_ERROR with the matching reqId after FETCH_START resolves to error", () => {
            const { result } = renderHook(() => useCategoryStatusManager());
            act(() => {
                result.current.dispatch("system.plans", {
                    type: "FETCH_START",
                    reqId: "1",
                });
                result.current.dispatch("system.plans", {
                    type: "FETCH_ERROR",
                    reqId: "1",
                    error: "superseded",
                });
            });
            const status = result.current.getStatus("system.plans");
            expect(status.phase).toBe("error");
            expect(status).toMatchObject({ error: "superseded" });
        });
    });

    it("resetAll wipes every known status and makes isAnyLoading false", () => {
        const { result } = renderHook(() => useCategoryStatusManager());
        act(() => {
            result.current.dispatch("tasks", {
                type: "FETCH_START",
                reqId: "r1",
            });
            result.current.dispatch("projects", {
                type: "FETCH_START",
                reqId: "r2",
            });
        });
        expect(result.current.isAnyLoading()).toBe(true);
        act(() => {
            result.current.resetAll();
        });
        expect(result.current.isAnyLoading()).toBe(false);
        expect(result.current.getStatus("tasks")).toEqual({ phase: "idle" });
        expect(result.current.getStatus("projects")).toEqual({
            phase: "idle",
        });
    });

    it("SCOPE_RESET drops every category back to idle", () => {
        const { result } = renderHook(() => useCategoryStatusManager());
        act(() => {
            result.current.dispatch("tasks", {
                type: "FETCH_START",
                reqId: "r1",
            });
            result.current.dispatch("projects", {
                type: "FETCH_START",
                reqId: "r2",
            });
            result.current.dispatch("tasks", { type: "SCOPE_RESET" });
            result.current.dispatch("projects", { type: "SCOPE_RESET" });
        });
        expect(result.current.getStatus("tasks")).toEqual({ phase: "idle" });
        expect(result.current.getStatus("projects")).toEqual({
            phase: "idle",
        });
        expect(result.current.isAnyLoading()).toBe(false);
    });
});

describe("useCategoryStatus (public consumer hook)", () => {
    const TENANT_ID = "t1";

    function makeWrapper(
        getCategoryStatus: (key: string) => CategoryStatus,
    ) {
        // `activeTenantId` is the scope segment the hook reads directly —
        // matches the fetcher's key source. `activeUserTenant` is kept on
        // the fixture so other consumers that still read it render the same
        // as in production; the status hook does NOT read it any more.
        const value = makeContextValue({
            activeTenantId: TENANT_ID,
            activeUserTenant: {
                _id: "ut1",
                userId: "u1",
                tenantId: TENANT_ID,
                role: "member",
            },
            getCategoryStatus,
        });
        return function Wrapper({ children }: { children: ReactNode }) {
            return createElement(
                DashboardDataContext.Provider,
                { value },
                children,
            );
        };
    }

    it("returns idle when no fetch has started for that category", () => {
        const getStatus = vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        );
        const { result } = renderHook(() => useCategoryStatus("tasks"), {
            wrapper: makeWrapper(getStatus),
        });
        expect(result.current).toEqual({ phase: "idle" });
    });

    it("constructs the same key as buildCacheKey(category, activeTenantId, filters) — key equality with internal fetcher", () => {
        const getStatus = vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        );
        const filters = { status: "pending", userId: "u1" };
        renderHook(() => useCategoryStatus("tasks", filters), {
            wrapper: makeWrapper(getStatus),
        });
        const expectedKey = buildCacheKey("tasks", TENANT_ID, filters);
        expect(getStatus).toHaveBeenCalledWith(expectedKey);
    });

    it("returns loading phase while fetch is in progress", () => {
        const loading: CategoryStatus = {
            phase: "loading",
            startedAt: 1000,
            reqId: "r1",
        };
        const getStatus = vi.fn((_key: string): CategoryStatus => loading);
        const { result } = renderHook(() => useCategoryStatus("tasks"), {
            wrapper: makeWrapper(getStatus),
        });
        expect(result.current).toEqual(loading);
    });

    it("returns success phase after fetch completes", () => {
        const success: CategoryStatus = {
            phase: "success",
            updatedAt: 2000,
        };
        const getStatus = vi.fn((_key: string): CategoryStatus => success);
        const { result } = renderHook(() => useCategoryStatus("tasks"), {
            wrapper: makeWrapper(getStatus),
        });
        expect(result.current).toEqual(success);
    });

    it("returns error phase when fetch fails", () => {
        const err: CategoryStatus = {
            phase: "error",
            error: "Network error",
            failedAt: 3000,
        };
        const getStatus = vi.fn((_key: string): CategoryStatus => err);
        const { result } = renderHook(() => useCategoryStatus("tasks"), {
            wrapper: makeWrapper(getStatus),
        });
        expect(result.current).toEqual(err);
    });

    it("treats undefined filters identically to null filters (both normalize to 'none')", () => {
        const getStatus = vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        );
        const wrapper = makeWrapper(getStatus);
        renderHook(() => useCategoryStatus("tasks"), { wrapper });
        renderHook(() => useCategoryStatus("tasks", null), { wrapper });
        const keyUndefined = getStatus.mock.calls[0]?.[0];
        const keyNull = getStatus.mock.calls[1]?.[0];
        expect(keyUndefined).toBe(keyNull);
        expect(keyUndefined).toBe(buildCacheKey("tasks", TENANT_ID, null));
    });

    it("includes variant segment in key when variant is provided", () => {
        const getStatus = vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        );
        renderHook(
            () => useCategoryStatus("tasks", null, "assigned"),
            { wrapper: makeWrapper(getStatus) },
        );
        const key = getStatus.mock.calls[0]?.[0];
        expect(key).toBe(
            buildCacheKey("tasks", TENANT_ID, null, "assigned"),
        );
        expect(key).toContain("assigned");
    });

    it("reads the unscoped `system.<cat>` key for system categories (matches useBulkFetch writer)", () => {
        const getStatus = vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        );
        renderHook(() => useCategoryStatus("system.plans"), {
            wrapper: makeWrapper(getStatus),
        });
        // System status keys are unscoped: no tenant/filter segment, so the
        // reader hits the same `"system.plans"` key the bulk fetcher writes.
        expect(getStatus).toHaveBeenCalledWith("system.plans");
        // Regression guard: the key must NOT carry a tenant/filter segment.
        // If the system branch ever regresses, the key reverts to the scoped
        // `"system.plans::<tenant>::none"` shape and this fails.
        const key = getStatus.mock.calls[0]?.[0];
        expect(key).not.toContain("::");
        expect(key).not.toContain(TENANT_ID);
    });

    it("throws a named error when mounted outside a DashboardDataContainer", () => {
        // Silence React's error-boundary log noise for this expected throw
        const errSpy = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        expect(() =>
            renderHook(() => useCategoryStatus("tasks")),
        ).toThrow(
            /useCategoryStatus must be used within DashboardDataContainer/,
        );
        errSpy.mockRestore();
    });

    it("returns the same reference across renders when the underlying manager has not dispatched", () => {
        const stored: CategoryStatus = { phase: "success", updatedAt: 1234 };
        const getStatus = vi.fn((_key: string): CategoryStatus => stored);
        const wrapper = makeWrapper(getStatus);
        const { result, rerender } = renderHook(
            () => useCategoryStatus("tasks"),
            { wrapper },
        );
        const first = result.current;
        rerender();
        expect(result.current).toBe(first);
    });

    it("reflects provider-value updates on re-render (loading -> success)", () => {
        const loading: CategoryStatus = {
            phase: "loading",
            startedAt: 1000,
            reqId: "r1",
        };
        const success: CategoryStatus = { phase: "success", updatedAt: 2000 };
        let currentStatus: CategoryStatus = loading;
        function Wrapper({ children }: { children: ReactNode }) {
            const value = makeContextValue({
                activeTenantId: TENANT_ID,
                activeUserTenant: {
                    _id: "ut1",
                    userId: "u1",
                    tenantId: TENANT_ID,
                    role: "member",
                },
                getCategoryStatus: (_key: string) => currentStatus,
            });
            return createElement(
                DashboardDataContext.Provider,
                { value },
                children,
            );
        }
        const { result, rerender } = renderHook(
            () => useCategoryStatus("tasks"),
            { wrapper: Wrapper },
        );
        expect(result.current).toEqual(loading);
        currentStatus = success;
        rerender();
        expect(result.current).toEqual(success);
    });

    // Phase 2 amendment regression test: the hook must read the tenant
    // segment of the cache key from `ctx.activeTenantId`, NOT from
    // `ctx.activeUserTenant.tenantId._id`. This is the architectural
    // guarantee Decision 1 makes — consumers watching the `userTenants`
    // fetch itself would otherwise see `idle` forever, because
    // `activeUserTenant` is only populated AFTER that fetch resolves.
    //
    // This test locks in the fix. Both providers below leave
    // `activeUserTenant` as `null`; the hook must still build the correct
    // key using `activeTenantId` alone.
    it("builds the key from ctx.activeTenantId — unaffected by activeUserTenant being unpopulated (Decision 1)", () => {
        const getStatus = vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        );
        let providerValue: DashboardContextValue = makeContextValue({
            activeTenantId: "t1",
            activeUserTenant: null,
            getCategoryStatus: getStatus,
        });
        function Wrapper({ children }: { children: ReactNode }) {
            return createElement(
                DashboardDataContext.Provider,
                { value: providerValue },
                children,
            );
        }
        const { rerender } = renderHook(
            () => useCategoryStatus("tasks"),
            { wrapper: Wrapper },
        );
        // First render: activeUserTenant is null but activeTenantId is
        // "t1" — the key MUST include "t1", matching the fetcher's key.
        expect(getStatus).toHaveBeenLastCalledWith(
            buildCacheKey("tasks", "t1", null),
        );
        // Scope change: activeTenantId flips to "t2"; activeUserTenant is
        // still null (stale from prior tenant / unresolved yet). The key
        // must track activeTenantId, not activeUserTenant.
        providerValue = makeContextValue({
            activeTenantId: "t2",
            activeUserTenant: null,
            getCategoryStatus: getStatus,
        });
        rerender();
        expect(getStatus).toHaveBeenLastCalledWith(
            buildCacheKey("tasks", "t2", null),
        );
    });
});
