import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
    getNextState,
    useCategoryStatus,
} from "../hooks/useCategoryStatus";
import type { CategoryStatus } from "../types/status.types";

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

describe("useCategoryStatus", () => {
    it("getStatus returns idle for unknown keys", () => {
        const { result } = renderHook(() => useCategoryStatus());
        expect(result.current.getStatus("missing")).toEqual({ phase: "idle" });
    });

    it("dispatch transitions state and getStatus reflects it", () => {
        const { result } = renderHook(() => useCategoryStatus());
        act(() => {
            result.current.dispatch("tasks", {
                type: "FETCH_START",
                reqId: "r1",
            });
        });
        expect(result.current.getStatus("tasks").phase).toBe("loading");
    });

    it("isAnyLoading returns true when at least one category is loading", () => {
        const { result } = renderHook(() => useCategoryStatus());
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
        const { result } = renderHook(() => useCategoryStatus());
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
        const { result } = renderHook(() => useCategoryStatus());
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
        const { result } = renderHook(() => useCategoryStatus());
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

    it("resetAll wipes every known status and makes isAnyLoading false", () => {
        const { result } = renderHook(() => useCategoryStatus());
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
        const { result } = renderHook(() => useCategoryStatus());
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
