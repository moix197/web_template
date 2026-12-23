import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { act, renderHook } from "@testing-library/react";

// Mock @moix197/base-ui — same rationale as useBulkFetch.test.ts: the barrel
// transitively pulls in modules that don't resolve in vitest.
vi.mock("@moix197/base-ui", () => ({
    postCall: vi.fn(),
}));

import { postCall } from "@moix197/base-ui";
import type {
    ClientCategoryConfigMap,
    OptimisticUpdateDef,
} from "@moix197/helpers";
import { useOptimisticUpdate } from "../hooks/useOptimisticUpdate";
import type { DashboardItem, FrontDataWriteFn } from "../types/dashboard.types";
import { makeClientConfig } from "./testConfigs";

type GetItemFn = (category: string, identifier: string) => DashboardItem | undefined;
type ShowNotificationFn = (result: unknown) => void;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeConfig(
    category: string,
    overrides: Partial<OptimisticUpdateDef> = {},
): ClientCategoryConfigMap {
    return {
        [category]: makeClientConfig(category, {
            optimisticUpdate: {
                enabled: true,
                debounceMs: 300,
                retryOnError: false,
                ...overrides,
            },
        }),
    };
}

function makeDisabledConfig(category: string): ClientCategoryConfigMap {
    return {
        [category]: makeClientConfig(category, {
            optimisticUpdate: { enabled: false, debounceMs: 300, retryOnError: false },
        }),
    };
}

const ITEM: DashboardItem = { _id: "item1", name: "Original", status: "active" };

function mountHook(params: {
    getItem?: Mock<GetItemFn>;
    updateFrontData?: Mock<FrontDataWriteFn>;
    config?: ClientCategoryConfigMap;
    showNotification?: Mock<ShowNotificationFn>;
}) {
    const getItem = params.getItem ?? vi.fn<GetItemFn>().mockReturnValue({ ...ITEM });
    const updateFrontData = params.updateFrontData ?? vi.fn<FrontDataWriteFn>();
    const config =
        params.config ?? makeConfig("filterPresets");
    const showNotification = params.showNotification ?? vi.fn<ShowNotificationFn>();

    return {
        ...renderHook(() =>
            useOptimisticUpdate({
                getItem,
                updateFrontData,
                config,
                showNotification,
            }),
        ),
        mocks: { getItem, updateFrontData, showNotification },
    };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(postCall).mockReset();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("useOptimisticUpdate", () => {
    // -----------------------------------------------------------------------
    // 1. Category with flag disabled: pessimistic path
    // -----------------------------------------------------------------------
    it("falls through to pessimistic postCall when optimisticUpdate is disabled", async () => {
        vi.mocked(postCall).mockResolvedValueOnce({
            err: false,
            result: { name: "Updated" },
        });

        const { result, mocks } = mountHook({
            config: makeDisabledConfig("filterPresets"),
        });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New" },
                { name: "New" },
                "/api/update",
            );
        });

        // No immediate optimistic update
        expect(mocks.updateFrontData).not.toHaveBeenCalled();

        // Flush the postCall promise
        await act(async () => {
            await vi.runAllTimersAsync();
        });

        expect(postCall).toHaveBeenCalledWith("/api/update", { name: "New" });
        expect(mocks.updateFrontData).toHaveBeenCalledWith(
            "filterPresets",
            "item1",
            { name: "Updated" },
            false,
        );
    });

    // -----------------------------------------------------------------------
    // 2. getItem returns null: falls through to pessimistic path
    // -----------------------------------------------------------------------
    it("falls through to pessimistic path when getItem returns null", async () => {
        const consoleWarn = vi
            .spyOn(console, "warn")
            .mockImplementation(() => {});

        vi.mocked(postCall).mockResolvedValueOnce({
            err: false,
            result: { name: "Created" },
        });

        const getItem = vi.fn<GetItemFn>().mockReturnValue(undefined);
        const { result, mocks } = mountHook({ getItem });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New" },
                { name: "New" },
                "/api/update",
            );
        });

        // No immediate optimistic patch — it fell through
        expect(mocks.updateFrontData).not.toHaveBeenCalled();
        expect(consoleWarn).toHaveBeenCalledWith(
            expect.stringContaining("not found in cache"),
        );

        await act(async () => {
            await vi.runAllTimersAsync();
        });

        expect(postCall).toHaveBeenCalledWith("/api/update", { name: "New" });
        expect(mocks.updateFrontData).toHaveBeenCalledWith(
            "filterPresets",
            "item1",
            { name: "Created" },
            false,
        );

        consoleWarn.mockRestore();
    });

    // -----------------------------------------------------------------------
    // 3. apiUrl undefined: rolls back, postCall never called
    // -----------------------------------------------------------------------
    it("rolls back immediately and throws when apiUrl is empty", () => {
        const updateFrontData = vi.fn<FrontDataWriteFn>();
        const { result } = mountHook({ updateFrontData });

        expect(() => {
            act(() => {
                result.current.optimisticUpdate(
                    "filterPresets",
                    "item1",
                    { name: "New" },
                    { name: "New" },
                    "",
                );
            });
        }).toThrow("apiUrl is required");

        // First call: optimistic patch. Second call: rollback to snapshot.
        expect(updateFrontData).toHaveBeenCalledTimes(2);

        // Rollback call restores original item
        expect(updateFrontData).toHaveBeenLastCalledWith(
            "filterPresets",
            "item1",
            expect.objectContaining({ name: "Original" }),
            false,
        );

        // postCall was never called
        expect(postCall).not.toHaveBeenCalled();
    });

    // -----------------------------------------------------------------------
    // 4. Happy path: immediate _isPending then success clears it
    // -----------------------------------------------------------------------
    it("applies optimistic patch immediately with _isPending then clears on success", async () => {
        vi.mocked(postCall).mockResolvedValueOnce({
            err: false,
            result: { _id: "item1", name: "New", status: "active" },
        });

        const updateFrontData = vi.fn<FrontDataWriteFn>();
        const { result } = mountHook({ updateFrontData });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New" },
                { name: "New" },
                "/api/update",
            );
        });

        // Immediate optimistic update with _isPending: true
        expect(updateFrontData).toHaveBeenCalledTimes(1);
        expect(updateFrontData).toHaveBeenCalledWith(
            "filterPresets",
            "item1",
            expect.objectContaining({ name: "New", _isPending: true }),
            false,
        );

        // Advance timers to fire the debounce
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        // Second call: success clears _isPending
        expect(updateFrontData).toHaveBeenCalledTimes(2);
        expect(updateFrontData).toHaveBeenLastCalledWith(
            "filterPresets",
            "item1",
            expect.objectContaining({
                _id: "item1",
                name: "New",
                _isPending: false,
            }),
            false,
        );
    });

    // -----------------------------------------------------------------------
    // 5. Error path: optimistic then rollback + notification
    // -----------------------------------------------------------------------
    it("rolls back to snapshot and fires notification on API error", async () => {
        vi.mocked(postCall).mockResolvedValueOnce({
            err: true,
            message: "Server error",
        });

        const updateFrontData = vi.fn<FrontDataWriteFn>();
        const showNotification = vi.fn<ShowNotificationFn>();
        const { result } = mountHook({ updateFrontData, showNotification });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New" },
                { name: "New" },
                "/api/update",
            );
        });

        // First call: optimistic
        expect(updateFrontData).toHaveBeenCalledTimes(1);
        expect(updateFrontData).toHaveBeenCalledWith(
            "filterPresets",
            "item1",
            expect.objectContaining({ _isPending: true }),
            false,
        );

        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        // Second call: rollback to snapshot
        expect(updateFrontData).toHaveBeenCalledTimes(2);
        expect(updateFrontData).toHaveBeenLastCalledWith(
            "filterPresets",
            "item1",
            expect.objectContaining({ name: "Original" }),
            false,
        );

        // Notification fired
        expect(showNotification).toHaveBeenCalledWith(
            expect.objectContaining({
                err: true,
                message: "Server error",
            }),
        );
    });

    // -----------------------------------------------------------------------
    // 6. Stale response: discarded
    // -----------------------------------------------------------------------
    it("discards a stale response when a newer version has been dispatched", async () => {
        let resolveFirst: (v: unknown) => void;
        const firstPromise = new Promise<unknown>((r) => {
            resolveFirst = r;
        });
        let resolveSecond: (v: unknown) => void;
        const secondPromise = new Promise<unknown>((r) => {
            resolveSecond = r;
        });

        vi.mocked(postCall)
            .mockReturnValueOnce(firstPromise)
            .mockReturnValueOnce(secondPromise);

        const updateFrontData = vi.fn<FrontDataWriteFn>();
        const getItem = vi.fn<GetItemFn>().mockReturnValue({ ...ITEM });
        const { result } = mountHook({ updateFrontData, getItem });

        // First call
        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "First" },
                { name: "First" },
                "/api/update",
            );
        });

        // Advance past first debounce
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        // Second call (newer version)
        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "Second" },
                { name: "Second" },
                "/api/update",
            );
        });

        // Advance past second debounce
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        // Now resolve the first (stale) response
        const callCountBeforeStale = updateFrontData.mock.calls.length;
        await act(async () => {
            resolveFirst!({
                err: false,
                result: { name: "First-response" },
            });
        });

        // The stale response should NOT cause an additional updateFrontData call
        expect(updateFrontData.mock.calls.length).toBe(callCountBeforeStale);

        // Resolve the second (current) response
        await act(async () => {
            resolveSecond!({
                err: false,
                result: { name: "Second-response" },
            });
        });

        // The current response SHOULD update
        expect(updateFrontData).toHaveBeenLastCalledWith(
            "filterPresets",
            "item1",
            expect.objectContaining({
                name: "Second-response",
                _isPending: false,
            }),
            false,
        );
    });

    // -----------------------------------------------------------------------
    // 7. Debounce: rapid calls result in one API call
    // -----------------------------------------------------------------------
    it("debounces rapid calls into a single API call", async () => {
        vi.mocked(postCall).mockResolvedValue({
            err: false,
            result: { name: "Final" },
        });

        const updateFrontData = vi.fn<FrontDataWriteFn>();
        const getItem = vi.fn<GetItemFn>().mockReturnValue({ ...ITEM });
        const { result } = mountHook({ updateFrontData, getItem });

        // Fire 3 rapid calls within debounce window
        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "A" },
                { name: "A" },
                "/api/update",
            );
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "B" },
                { name: "B" },
                "/api/update",
            );
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "C" },
                { name: "C" },
                "/api/update",
            );
        });

        // Advance past the final debounce
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        // Only one postCall fired (the last debounced one)
        expect(postCall).toHaveBeenCalledTimes(1);
        // The payload is from the last call
        expect(postCall).toHaveBeenCalledWith("/api/update", { name: "C" });
    });

    // -----------------------------------------------------------------------
    // 8. Mid-flight new change: in-flight response discarded by version counter
    // -----------------------------------------------------------------------
    it("discards in-flight response when user edits again during API call", async () => {
        let resolveApi: (v: unknown) => void;
        const apiPromise = new Promise<unknown>((r) => {
            resolveApi = r;
        });

        vi.mocked(postCall)
            .mockReturnValueOnce(apiPromise)
            .mockResolvedValueOnce({
                err: false,
                result: { name: "Second-response" },
            });

        const updateFrontData = vi.fn<FrontDataWriteFn>();
        const getItem = vi.fn<GetItemFn>().mockReturnValue({ ...ITEM });
        const { result } = mountHook({ updateFrontData, getItem });

        // First update
        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "First" },
                { name: "First" },
                "/api/update",
            );
        });

        // Advance past debounce — fires the first postCall
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        expect(postCall).toHaveBeenCalledTimes(1);

        // User edits again while first API call is in flight
        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "Second" },
                { name: "Second" },
                "/api/update",
            );
        });

        // Resolve the first API call (now stale)
        const callCountBefore = updateFrontData.mock.calls.length;
        await act(async () => {
            resolveApi!({
                err: false,
                result: { name: "First-response" },
            });
        });

        // The in-flight response should be discarded (stale version)
        expect(updateFrontData.mock.calls.length).toBe(callCountBefore);

        // Advance past second debounce
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        // Second postCall was fired
        expect(postCall).toHaveBeenCalledTimes(2);

        // The second response resolves and applies
        expect(updateFrontData).toHaveBeenLastCalledWith(
            "filterPresets",
            "item1",
            expect.objectContaining({
                name: "Second-response",
                _isPending: false,
            }),
            false,
        );
    });

    // -----------------------------------------------------------------------
    // 9. _isPending stripped from API payload
    // -----------------------------------------------------------------------
    it("strips _isPending from the payload sent to postCall", async () => {
        vi.mocked(postCall).mockResolvedValueOnce({
            err: false,
            result: { name: "ok" },
        });

        const { result } = mountHook({});

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New", _isPending: true },
                { name: "New", _isPending: true },
                "/api/update",
            );
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        const payload = vi.mocked(postCall).mock.calls[0]![1];
        expect(payload).not.toHaveProperty("_isPending");
        expect(payload).toEqual({ name: "New" });
    });

    // -----------------------------------------------------------------------
    // 10. Retry action present when retryOnError: true; absent when false
    // -----------------------------------------------------------------------
    it("includes retry action in notification when retryOnError is true", async () => {
        vi.mocked(postCall).mockResolvedValueOnce({
            err: true,
            message: "fail",
        });

        const showNotification = vi.fn<ShowNotificationFn>();
        const { result } = mountHook({
            showNotification,
            config: makeConfig("filterPresets", { retryOnError: true }),
        });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New" },
                { name: "New" },
                "/api/update",
            );
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        expect(showNotification).toHaveBeenCalledWith(
            expect.objectContaining({
                err: true,
                action: expect.objectContaining({
                    label: "Retry",
                    onClick: expect.any(Function),
                }),
            }),
        );
    });

    it("does not include retry action when retryOnError is false", async () => {
        vi.mocked(postCall).mockResolvedValueOnce({
            err: true,
            message: "fail",
        });

        const showNotification = vi.fn<ShowNotificationFn>();
        const { result } = mountHook({
            showNotification,
            config: makeConfig("filterPresets", { retryOnError: false }),
        });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New" },
                { name: "New" },
                "/api/update",
            );
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        expect(showNotification).toHaveBeenCalledWith(
            expect.not.objectContaining({
                action: expect.anything(),
            }),
        );
    });

    // -----------------------------------------------------------------------
    // 11. Unmount mid-debounce: timer cancelled, postCall never called
    // -----------------------------------------------------------------------
    it("cancels pending timers on cleanup so postCall never fires", async () => {
        const { result, unmount } = mountHook({});

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New" },
                { name: "New" },
                "/api/update",
            );
        });

        // Cancel timers (simulates unmount cleanup)
        act(() => {
            result.current.cancelPendingTimers();
        });

        // Advance past debounce
        await act(async () => {
            await vi.advanceTimersByTimeAsync(500);
        });

        // postCall should never have been called
        expect(postCall).not.toHaveBeenCalled();

        unmount();
    });

    // -----------------------------------------------------------------------
    // Additional: all updateFrontData calls use isError: false
    // -----------------------------------------------------------------------
    it("always passes isError=false to updateFrontData", async () => {
        vi.mocked(postCall).mockResolvedValueOnce({
            err: false,
            result: { name: "ok" },
        });

        const updateFrontData = vi.fn<FrontDataWriteFn>();
        const { result } = mountHook({ updateFrontData });

        act(() => {
            result.current.optimisticUpdate(
                "filterPresets",
                "item1",
                { name: "New" },
                { name: "New" },
                "/api/update",
            );
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });

        // Every call to updateFrontData should have isError=false (4th arg)
        for (const call of updateFrontData.mock.calls) {
            expect(call[3]).toBe(false);
        }
    });
});
