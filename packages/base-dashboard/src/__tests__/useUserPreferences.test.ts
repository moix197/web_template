import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";

// Mock @moix197/base-ui before any local imports — the barrel transitively
// pulls in UI components that don't resolve in vitest.
vi.mock("@moix197/base-ui", () => ({
    postCall: vi.fn(),
    mergeObjects: (a: object | null | undefined, b: object | null | undefined) => ({
        ...(a || {}),
        ...(b || {}),
    }),
    getCall: vi.fn(),
}));

// Mock @moix197/helpers to provide DEFAULT_PREFERENCES in the test environment
vi.mock("@moix197/helpers", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@moix197/helpers")>();
    return {
        // Pure property readers the dashboard hooks use on server JSON.
        readProperty: actual.readProperty,
        readPropertyStrict: actual.readPropertyStrict,
        isRecord: actual.isRecord,
        getByPathStrict: actual.getByPathStrict,
        DEFAULT_PREFERENCES: {
            theme: "system",
            locale: "",
            boxes: {},
            activeFilterPresets: {},
        },
        hasActiveFilters: (f: Record<string, unknown> | null | undefined) =>
            f && Object.keys(f).length > 0,
    };
});

import { postCall } from "@moix197/base-ui";
import { useUserPreferences, applyDotPath } from "../hooks/useUserPreferences";
import { DashboardDataContext } from "../providers/dashboardDataContext";
import type {
    DashboardContextValue,
    DashboardItem,
    GetAllItemsFn,
} from "../types/dashboard.types";
import { makeContextValue } from "./testContext";
import type { BoxPatch } from "@moix197/helpers";
import { isRecord, readProperty } from "@moix197/helpers";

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
    docs: DashboardItem[],
    overrides: Partial<DashboardContextValue> = {},
): DashboardContextValue {
    return makeContextValue({
        userPreferences: docs,
        activeTenantId: "t1",
        getAllItems: vi.fn<GetAllItemsFn>(async () => ({
            data: docs,
            metadata: { allowed: true },
        })),
        getCachedData: vi.fn<DashboardContextValue["getCachedData"]>().mockReturnValue(docs),
        ...overrides,
    });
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

/** Fixture doc with required tenantId + userTenantId for all existing-doc tests. */
function makeDoc(preferences: Record<string, unknown> = {}) {
    return {
        _id: "doc1",
        tenantId: "tenant-abc",
        userTenantId: "ut-123",
        preferences: { ...DEFAULT_PREFS, ...preferences },
    };
}

// ---------------------------------------------------------------------------
// Tests — hook behaviour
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
            { _id: "doc1", tenantId: "tenant-abc", userTenantId: "ut-123", preferences: storedPrefs },
        ]);

        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        expect(result.current.preferences.theme).toBe("dark");
        expect(result.current.preferences.locale).toBe("es");
        expect(result.current.preferences.boxes).toEqual({ statsPanel: false });
    });

    it("calls /api/create when no document exists (close-patch)", async () => {
        const mockedPostCall = vi.mocked(postCall);
        mockedPostCall.mockResolvedValueOnce({ err: false });

        const ctx = makeCtx([]);
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        const patch: BoxPatch = { path: "boxes.statsPanel", value: false };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        expect(mockedPostCall).toHaveBeenCalledWith(
            "/api/create",
            expect.objectContaining({
                category: "userPreferences",
                activeTenant: { _id: "t1" },
                data: expect.objectContaining({
                    preferences: expect.objectContaining({
                        boxes: { statsPanel: false },
                    }),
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
            [makeDoc()],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        const patch: BoxPatch = { path: "boxes.statsPanel", value: false };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        expect(optimisticUpdate).toHaveBeenCalledWith(
            "userPreferences",
            "doc1",
            expect.objectContaining({
                preferences: expect.objectContaining({
                    boxes: { statsPanel: false },
                }),
            }),
            expect.objectContaining({
                category: "userPreferences",
                activeTenant: { _id: "t1" },
                id: "doc1",
                data: {
                    preferences: expect.objectContaining({
                        boxes: { statsPanel: false },
                    }),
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
            [makeDoc()],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        const patch: BoxPatch = { path: "boxes.statsPanel", value: false };
        await act(async () => {
            await result.current.updatePreference(patch);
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

        const patch: BoxPatch = { path: "boxes.statsPanel", value: false };
        await act(async () => {
            await result.current.updatePreference(patch);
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

        const patch: BoxPatch = { path: "boxes.statsPanel", value: false };
        await act(async () => {
            await expect(
                result.current.updatePreference(patch),
            ).rejects.toThrow("Server error");
        });

        expect(clearCategoryCache).not.toHaveBeenCalled();
    });

    it("builds correct create payload for nested close-patch when no doc exists", async () => {
        const mockedPostCall = vi.mocked(postCall);
        mockedPostCall.mockResolvedValueOnce({ err: false });

        const ctx = makeCtx([]);
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        const patch: BoxPatch = { path: "boxes.dashboard", value: false };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        expect(mockedPostCall).toHaveBeenCalledWith(
            "/api/create",
            expect.objectContaining({
                category: "userPreferences",
                data: {
                    preferences: expect.objectContaining({
                        boxes: { dashboard: false },
                    }),
                },
            }),
        );
    });

    it("passes correct patch payload for unset (reopen) via optimisticUpdate", async () => {
        const optimisticUpdate = vi.fn();
        const ctx = makeCtx(
            [makeDoc({ boxes: { statsPanel: false } })],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        const patch: BoxPatch = { path: "boxes.statsPanel", unset: true };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        expect(optimisticUpdate).toHaveBeenCalledWith(
            "userPreferences",
            "doc1",
            expect.objectContaining({
                preferences: expect.objectContaining({ boxes: {} }),
            }),
            expect.objectContaining({
                category: "userPreferences",
                activeTenant: { _id: "t1" },
                id: "doc1",
                data: {
                    preferences: expect.objectContaining({ boxes: {} }),
                },
            }),
            "/api/update",
        );
    });
});

// ---------------------------------------------------------------------------
// Phase 3 — guard + sparse behaviour
// ---------------------------------------------------------------------------

describe("useUserPreferences — Phase 3: skip-while-loading + sparse semantics", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("drops call and makes zero API calls when data is null (isLoading = true)", async () => {
        // Simulate loading state: ctx.userPreferences is null/undefined so the
        // synchronous slice path in useDashboardData does not apply data, and
        // getAllItems is never called (returning null keeps data === null).
        // `data: null` is deliberately outside `FetchResult<DashboardItem[]>`
        // (see report): the hook applies non-undefined data as-is.
        const ctx = makeCtx([], {
            userPreferences: undefined,
            getCachedData: vi.fn<DashboardContextValue["getCachedData"]>().mockReturnValue(null),
            getAllItems: vi.fn<GetAllItemsFn>().mockResolvedValue({
                data: null as never,
                metadata: { allowed: true },
            }),
        });

        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        // data is still null → isLoading = true (no ctx[category] slice to apply).
        expect(result.current.isLoading).toBe(true);

        const patch: BoxPatch = { path: "boxes.statsPanel", value: false };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        // Zero API calls — silently dropped during loading window.
        expect(vi.mocked(postCall)).not.toHaveBeenCalled();
    });

    it("new user opens a box (unset-patch, no doc) — zero API calls (open = absent = no-op)", async () => {
        // Fixture: new user — no doc yet.
        // tenantId + userTenantId included per CLAUDE.md invariant.
        const ctx = makeCtx([]);
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        // Flush so data = [] (resolved, no doc).
        await act(async () => {});

        expect(result.current.isLoading).toBe(false);

        // Opening a box → unset-patch; absent key is a no-op → no create.
        const patch: BoxPatch = { path: "boxes.statsPanel", unset: true };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        // No API call — unset on a key that doesn't exist yet is a no-op.
        expect(vi.mocked(postCall)).not.toHaveBeenCalled();
    });

    it("new user closes first box — exactly one POST /api/create; doc has boxes.<id>=false and no extra keys", async () => {
        const mockedPostCall = vi.mocked(postCall);
        mockedPostCall.mockResolvedValueOnce({ err: false });

        // Fixture: new user — no doc; tenantId + userTenantId per CLAUDE.md.
        const ctx = makeCtx([], {
            activeTenantId: "tenant-abc",
        });
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        expect(result.current.isLoading).toBe(false);

        const patch: BoxPatch = { path: "boxes.statsPanel", value: false };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        // Exactly one POST to /api/create.
        expect(mockedPostCall).toHaveBeenCalledTimes(1);
        expect(mockedPostCall).toHaveBeenCalledWith(
            "/api/create",
            expect.objectContaining({
                category: "userPreferences",
                activeTenant: { _id: "tenant-abc" },
                data: {
                    preferences: expect.objectContaining({
                        boxes: { statsPanel: false },
                    }),
                },
            }),
        );

        // The created doc must NOT contain extra truthy box entries.
        const callArgs = mockedPostCall.mock.calls[0]?.[1];
        if (typeof callArgs !== "object" || callArgs === null) {
            throw new Error("expected postCall to be called with a JSON body");
        }
        const createdBoxes = readProperty(
            readProperty(callArgs.data, "preferences"),
            "boxes",
        );
        if (!isRecord(createdBoxes)) {
            throw new Error("expected the created doc to carry a boxes object");
        }
        expect(Object.keys(createdBoxes)).toEqual(["statsPanel"]);
        expect(createdBoxes.statsPanel).toBe(false);
    });

    it("existing doc + close-patch → PATCH /api/update (not create); fixture includes tenantId + userTenantId", async () => {
        const optimisticUpdate = vi.fn();
        // Fixture with required tenantId + userTenantId.
        const ctx = makeCtx(
            [makeDoc()],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        const patch: BoxPatch = { path: "boxes.statsPanel", value: false };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        // Should call optimisticUpdate (→ PATCH), not postCall (→ POST create).
        expect(optimisticUpdate).toHaveBeenCalledWith(
            "userPreferences",
            "doc1",
            expect.any(Object),
            expect.objectContaining({
                category: "userPreferences",
            }),
            "/api/update",
        );
        expect(vi.mocked(postCall)).not.toHaveBeenCalled();
    });

    it("existing doc + unset-patch → PATCH /api/update; resulting boxes has the key removed; siblings untouched", async () => {
        const optimisticUpdate = vi.fn();
        // Doc has two closed boxes — unset should only remove the target.
        // Fixture includes tenantId + userTenantId per CLAUDE.md.
        const ctx = makeCtx(
            [makeDoc({ boxes: { statsPanel: false, recentItems: false } })],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        const patch: BoxPatch = { path: "boxes.statsPanel", unset: true };
        await act(async () => {
            await result.current.updatePreference(patch);
        });

        // PATCH must be called (not create).
        expect(optimisticUpdate).toHaveBeenCalledWith(
            "userPreferences",
            "doc1",
            expect.any(Object),
            expect.objectContaining({ category: "userPreferences" }),
            "/api/update",
        );

        // Resulting preferences: statsPanel removed, recentItems sibling preserved.
        const callArgs = optimisticUpdate.mock.calls[0]!;
        const writtenPrefs = callArgs[2].preferences;
        expect(writtenPrefs.boxes).toEqual({ recentItems: false });
        expect(writtenPrefs.boxes.statsPanel).toBeUndefined();
        expect(writtenPrefs.boxes.recentItems).toBe(false);

        // No POST create.
        expect(vi.mocked(postCall)).not.toHaveBeenCalled();
    });

    it("idempotency: two sequential close-patches on existing doc → exactly two PATCH calls, zero POST create", async () => {
        const optimisticUpdate = vi.fn();
        // Fixture includes tenantId + userTenantId per CLAUDE.md.
        const ctx = makeCtx(
            [makeDoc()],
            { optimisticUpdate },
        );
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        const patch1: BoxPatch = { path: "boxes.statsPanel", value: false };
        const patch2: BoxPatch = { path: "boxes.recentItems", value: false };

        await act(async () => {
            await result.current.updatePreference(patch1);
        });
        await act(async () => {
            await result.current.updatePreference(patch2);
        });

        // Exactly two optimisticUpdate (PATCH) calls, zero POST creates.
        expect(optimisticUpdate).toHaveBeenCalledTimes(2);
        expect(vi.mocked(postCall)).not.toHaveBeenCalled();

        // Both calls target /api/update.
        expect(optimisticUpdate.mock.calls[0]![4]).toBe("/api/update");
        expect(optimisticUpdate.mock.calls[1]![4]).toBe("/api/update");
    });
});

// ---------------------------------------------------------------------------
// Phase 3 — scalar preference patches (theme / locale)
// ---------------------------------------------------------------------------

describe("useUserPreferences — scalar patches (theme / locale)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("no-doc (create): scalar theme set-patch → POST /api/create with preferences.theme=dark; no optimisticUpdate", async () => {
        const mockedPostCall = vi.mocked(postCall);
        mockedPostCall.mockResolvedValueOnce({ err: false });

        const optimisticUpdate = vi.fn();
        // New user — no doc. tenantId + userTenantId not applicable (no doc),
        // but ctx carries the active tenant.
        const ctx = makeCtx([], { optimisticUpdate });
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            // Scalar patch shape produced by buildPreferencePatchFromFormData
            // from the config form `cb` (theme/locale relative to preferences).
            await result.current.updatePreference({ path: "theme", value: "dark" });
        });

        expect(mockedPostCall).toHaveBeenCalledWith(
            "/api/create",
            expect.objectContaining({
                category: "userPreferences",
                data: expect.objectContaining({
                    preferences: expect.objectContaining({ theme: "dark" }),
                }),
            }),
        );
        expect(optimisticUpdate).not.toHaveBeenCalled();
    });

    it("existing-doc (update): scalar locale set-patch → optimisticUpdate /api/update with merged locale=es; no postCall", async () => {
        const optimisticUpdate = vi.fn();
        // Existing doc — fixture includes tenantId + userTenantId per CLAUDE.md.
        const ctx = makeCtx([makeDoc()], { optimisticUpdate });
        const { result } = renderHook(() => useUserPreferences(), {
            wrapper: makeWrapper(ctx),
        });

        await act(async () => {});

        await act(async () => {
            await result.current.updatePreference({ path: "locale", value: "es" });
        });

        expect(optimisticUpdate).toHaveBeenCalledWith(
            "userPreferences",
            "doc1",
            expect.objectContaining({
                preferences: expect.objectContaining({ locale: "es" }),
            }),
            expect.objectContaining({
                category: "userPreferences",
                id: "doc1",
                data: expect.objectContaining({
                    preferences: expect.objectContaining({ locale: "es" }),
                }),
            }),
            "/api/update",
        );
        expect(vi.mocked(postCall)).not.toHaveBeenCalled();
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
