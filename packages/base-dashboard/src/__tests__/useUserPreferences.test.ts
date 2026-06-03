import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";

// Mock @moix197/base-ui before any local imports — the barrel transitively
// pulls in UI components that don't resolve in vitest.
vi.mock("@moix197/base-ui", () => ({
    postCall: vi.fn(),
    mergeObjects: (a: any, b: any) => ({ ...(a || {}), ...(b || {}) }),
    getCall: vi.fn(),
}));

// Mock @moix197/helpers to provide DEFAULT_PREFERENCES in the test environment
vi.mock("@moix197/helpers", () => ({
    DEFAULT_PREFERENCES: {
        theme: "system",
        locale: "",
        boxes: {},
        activeFilterPresets: {},
    },
    hasActiveFilters: (f: any) => f && Object.keys(f).length > 0,
}));

import { postCall } from "@moix197/base-ui";
import { useUserPreferences, applyDotPath } from "../hooks/useUserPreferences";
import { DashboardDataContext } from "../providers/dashboardDataContext";
import type { DashboardContextValue } from "../types/dashboard.types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_PREFS = {
    theme: "system",
    locale: "",
    boxes: {},
    activeFilterPresets: {},
};

/**
 * Build a minimal DashboardContextValue that routes useDashboardData calls
 * to `getAllItems` returning the given `docs` array.
 */
function makeCtx(
    docs: any[],
    overrides: Partial<DashboardContextValue> = {},
): DashboardContextValue {
    return {
        userPreferences: docs,
        activeTenantId: "t1",
        activeUserTenant: null,
        isLoading: false,
        cacheVersion: 0,
        config: {},
        system: {},
        getAllItems: vi.fn(async () => ({ data: docs, metadata: { allowed: true } })),
        getSystemItems: vi.fn(),
        getAssignedItems: vi.fn(),
        getCachedData: vi.fn().mockReturnValue(docs),
        getItem: vi.fn().mockReturnValue(undefined),
        updateFrontData: vi.fn(),
        attachItemToFrontData: vi.fn(),
        removeItemFromFrontData: vi.fn(),
        clearCategoryCache: vi.fn().mockReturnValue([]),
        getCategoryStatus: vi.fn().mockReturnValue({ phase: "idle" }),
        bulkFetch: vi.fn(),
        optimisticUpdate: vi.fn(),
        ...overrides,
    } as unknown as DashboardContextValue;
}

function makeWrapper(ctx: DashboardContextValue) {
    return function Wrapper({ children }: { children: ReactNode }) {
        return createElement(
            DashboardDataContext.Provider,
            { value: ctx },
            children,
        );
    };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("useUserPreferences", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns DEFAULT_PREFERENCES when the data array is empty (no doc exists)", async () => {
        // ctx.userPreferences is [] → `data` will be set to [] by useDashboardData
        const ctx = makeCtx([]);
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        // isLoading starts true (data === null), then resolves to false once
        // useDashboardData sets the state to the empty array.
        // We use act to flush the effect.
        await act(async () => {});

        expect(result.current.isLoading).toBe(false);
        expect(result.current.preferences).toEqual(DEFAULT_PREFS);
    });

    it("unwraps data[0].preferences when the array has one document", async () => {
        const storedPrefs = {
            theme: "dark",
            locale: "es",
            boxes: { statsPanel: false },
            activeFilterPresets: {},
        };
        const ctx = makeCtx([
            { _id: "doc1", preferences: storedPrefs },
        ]);

        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        expect(result.current.preferences.theme).toBe("dark");
        expect(result.current.preferences.locale).toBe("es");
        expect(result.current.preferences.boxes).toEqual({ statsPanel: false });
    });

    it("calls /api/create when no document exists", async () => {
        const mockedPostCall = vi.mocked(postCall);
        mockedPostCall.mockResolvedValueOnce({ err: false });

        const ctx = makeCtx([]);
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            await result.current.updatePreference("theme", "dark");
        });

        expect(mockedPostCall).toHaveBeenCalledWith(
            "/api/create",
            expect.objectContaining({
                category: "userPreferences",
                activeTenant: { _id: "t1" },
                data: expect.objectContaining({
                    preferences: expect.objectContaining({ theme: "dark" }),
                }),
            }),
        );
        // Should NOT call /api/update
        expect(mockedPostCall).not.toHaveBeenCalledWith(
            "/api/update",
            expect.anything(),
        );
    });

    it("calls optimisticUpdate (not postCall) when a document already exists", async () => {
        const optimisticUpdate = vi.fn();
        const ctx = makeCtx(
            [{ _id: "doc1", preferences: { ...DEFAULT_PREFS, theme: "system" } }],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            await result.current.updatePreference("theme", "dark");
        });

        expect(optimisticUpdate).toHaveBeenCalledWith(
            "userPreferences",
            "doc1",
            expect.objectContaining({
                preferences: expect.objectContaining({ theme: "dark" }),
            }),
            expect.objectContaining({
                category: "userPreferences",
                activeTenant: { _id: "t1" },
                id: "doc1",
                data: {
                    preferences: expect.objectContaining({ theme: "dark" }),
                },
            }),
            "/api/update",
        );
        // Should NOT call postCall at all for an existing document
        expect(vi.mocked(postCall)).not.toHaveBeenCalled();
    });

    it("passes the full merged preferences for nested updates (boxes.statsPanel) via optimisticUpdate", async () => {
        const optimisticUpdate = vi.fn();
        const ctx = makeCtx(
            [{ _id: "doc1", preferences: { ...DEFAULT_PREFS } }],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            await result.current.updatePreference("boxes.statsPanel", false);
        });

        expect(optimisticUpdate).toHaveBeenCalledWith(
            "userPreferences",
            "doc1",
            expect.objectContaining({
                preferences: expect.objectContaining({
                    boxes: { statsPanel: false },
                    theme: "system",
                    locale: "",
                }),
            }),
            expect.objectContaining({
                data: {
                    preferences: expect.objectContaining({
                        boxes: { statsPanel: false },
                        theme: "system",
                        locale: "",
                    }),
                },
            }),
            "/api/update",
        );
    });

    it("invalidates the userPreferences cache after a successful create (no doc exists)", async () => {
        const mockedPostCall = vi.mocked(postCall);
        mockedPostCall.mockResolvedValueOnce({ err: false });

        const clearCategoryCache = vi.fn().mockReturnValue([]);
        const ctx = makeCtx(
            [],
            { clearCategoryCache },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            await result.current.updatePreference("theme", "light");
        });

        expect(clearCategoryCache).toHaveBeenCalledWith("userPreferences");
    });

    it("does not invalidate cache when postCall returns an error during create", async () => {
        const mockedPostCall = vi.mocked(postCall);
        mockedPostCall.mockResolvedValueOnce({ err: true, message: "Server error" });

        const clearCategoryCache = vi.fn().mockReturnValue([]);
        const ctx = makeCtx(
            [],
            { clearCategoryCache },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            await expect(
                result.current.updatePreference("theme", "dark"),
            ).rejects.toThrow("Server error");
        });

        expect(clearCategoryCache).not.toHaveBeenCalled();
    });

    it("builds correct create payload for nested path when no doc exists", async () => {
        const mockedPostCall = vi.mocked(postCall);
        mockedPostCall.mockResolvedValueOnce({ err: false });

        const ctx = makeCtx([]);
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            await result.current.updatePreference("boxes.dashboard", true);
        });

        expect(mockedPostCall).toHaveBeenCalledWith(
            "/api/create",
            expect.objectContaining({
                category: "userPreferences",
                data: {
                    preferences: expect.objectContaining({
                        boxes: { dashboard: true },
                    }),
                },
            }),
        );
    });

    it("passes correct patch payload for updatePreference('locale', 'es') via optimisticUpdate", async () => {
        const optimisticUpdate = vi.fn();
        const ctx = makeCtx(
            [{ _id: "doc1", preferences: { ...DEFAULT_PREFS } }],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            await result.current.updatePreference("locale", "es");
        });

        expect(optimisticUpdate).toHaveBeenCalledWith(
            "userPreferences",
            "doc1",
            expect.objectContaining({
                preferences: expect.objectContaining({ locale: "es" }),
            }),
            expect.objectContaining({
                category: "userPreferences",
                activeTenant: { _id: "t1" },
                id: "doc1",
                data: {
                    preferences: expect.objectContaining({ locale: "es" }),
                },
            }),
            "/api/update",
        );
    });
});

// ---------------------------------------------------------------------------
// applyDotPath — set + deletion (sparse box patches)
// ---------------------------------------------------------------------------

describe("applyDotPath", () => {
    it("set-patch stores the value at a nested key; sibling untouched", () => {
        const input = { boxes: { other: false } };
        const result = applyDotPath(
            { ...input, boxes: { ...input.boxes } },
            "boxes.statsPanel",
            false,
        );
        expect(result.boxes).toEqual({ other: false, statsPanel: false });
        // input not mutated
        expect(input.boxes).toEqual({ other: false });
    });

    it("unset-patch removes the leaf key; sibling on same parent untouched", () => {
        const input = { boxes: { statsPanel: false, other: false } };
        const result = applyDotPath(input, "boxes.statsPanel", undefined, true);
        expect(result.boxes).toEqual({ other: false });
        expect((result.boxes as Record<string, unknown>).statsPanel).toBeUndefined();
        // input not mutated
        expect(input.boxes).toEqual({ statsPanel: false, other: false });
    });

    it("unset-patch on empty boxes leaves parent as {} (not undefined)", () => {
        const result = applyDotPath({ boxes: {} }, "boxes.statsPanel", undefined, true);
        expect(result.boxes).toEqual({});
        expect(result.boxes).not.toBeUndefined();
    });

    it("unset-patch for a nonexistent key is a no-op (no error, content unchanged)", () => {
        const result = applyDotPath(
            { boxes: { other: false } },
            "boxes.missing",
            undefined,
            true,
        );
        expect(result.boxes).toEqual({ other: false });
    });

    it("round-trip: set-patch then unset-patch restores the open (absent) state", () => {
        const closed = applyDotPath({ boxes: {} }, "boxes.statsPanel", false);
        expect(closed.boxes).toEqual({ statsPanel: false });
        const reopened = applyDotPath(
            closed,
            "boxes.statsPanel",
            undefined,
            true,
        );
        expect(reopened.boxes).toEqual({});
    });
});
