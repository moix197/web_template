import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

// Mock `@moix197/base-ui` for the same reason as useCategoryStatus.test.ts /
// useWidgetData.test.ts: the real barrel transitively imports modules that
// don't resolve in vitest.
vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    postCall: vi.fn(),
    mergeObjects: (a: any, b: any) => ({ ...(a || {}), ...(b || {}) }),
}));

import { useRelatedItemsData } from "../hooks/useRelatedItemsData";
import type { UseRelatedItemsDataParams } from "../hooks/useRelatedItemsData";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import type { DashboardContextValue } from "../providers/DashboardDataContextProvider";
import type { CategoryStatus } from "../types/status.types";

type CtxOverrides = Partial<DashboardContextValue>;

function makeCtx(overrides: CtxOverrides = {}): DashboardContextValue {
    return {
        system: {},
        config: {},
        isLoading: false,
        cacheVersion: 0,
        activeUserTenant: { tenantId: { _id: "t1" } },
        getAllItems: vi.fn().mockResolvedValue({
            data: [],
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

const mainRelatedItem = {
    name: "tasks",
    showAtMain: true,
    relatedValue: "projectId",
    passedValue: "_id",
};

const regularTabItemDef = {
    name: "notes",
    showAtMain: false,
    relatedValue: "projectId",
    passedValue: "_id",
};

const defaultParams: UseRelatedItemsDataParams = {
    relatedItems: [mainRelatedItem, regularTabItemDef],
    parentCategory: "projects",
    parentItemId: "p1",
    parentItemData: { _id: "p1" },
    activeTab: "general",
};

describe("useRelatedItemsData — error handling", () => {
    it("sets mainRelatedError when getAllItems rejects for a showAtMain item", async () => {
        const getAllItems = vi.fn().mockRejectedValue(new Error("main-boom"));
        const ctx = makeCtx({ getAllItems });
        const { result } = renderHook(
            () => useRelatedItemsData(defaultParams),
            { wrapper: wrapperFor(ctx) },
        );
        await waitFor(() => {
            expect(result.current.mainRelatedError).toBe("main-boom");
        });
    });

    it("sets regularTabError when getAllItems rejects for the active tab item", async () => {
        const getAllItems = vi.fn().mockRejectedValue(new Error("tab-boom"));
        const ctx = makeCtx({ getAllItems });
        const { result } = renderHook(
            () =>
                useRelatedItemsData({ ...defaultParams, activeTab: "notes" }),
            { wrapper: wrapperFor(ctx) },
        );
        await waitFor(() => {
            expect(result.current.regularTabError).toBe("tab-boom");
        });
    });

    it("sets isLoadingMainRelated false in finally block after rejection", async () => {
        const getAllItems = vi.fn().mockRejectedValue(new Error("main-boom"));
        const ctx = makeCtx({ getAllItems });
        const { result } = renderHook(
            () => useRelatedItemsData(defaultParams),
            { wrapper: wrapperFor(ctx) },
        );
        await waitFor(() => {
            expect(result.current.mainRelatedError).toBe("main-boom");
        });
        expect(result.current.isLoadingMainRelated).toBe(false);
    });

    it("sets isLoadingRegularTab false in finally block after rejection", async () => {
        const getAllItems = vi.fn().mockRejectedValue(new Error("tab-boom"));
        const ctx = makeCtx({ getAllItems });
        const { result } = renderHook(
            () =>
                useRelatedItemsData({ ...defaultParams, activeTab: "notes" }),
            { wrapper: wrapperFor(ctx) },
        );
        await waitFor(() => {
            expect(result.current.regularTabError).toBe("tab-boom");
        });
        expect(result.current.isLoadingRegularTab).toBe(false);
    });

    it("mainRelated error does not affect regularTab group (independent try/catch blocks)", async () => {
        // With activeTab === "general" the regularTab effect exits early and
        // never calls getAllItems. A rejection in the mainRelated group must
        // leave regularTabError at null — group isolation.
        const getAllItems = vi.fn().mockRejectedValue(new Error("main-boom"));
        const ctx = makeCtx({ getAllItems });
        const { result } = renderHook(
            () => useRelatedItemsData(defaultParams),
            { wrapper: wrapperFor(ctx) },
        );
        await waitFor(() => {
            expect(result.current.mainRelatedError).toBe("main-boom");
        });
        expect(result.current.regularTabError).toBe(null);
    });

    it("mainRelatedError resets to null on subsequent successful fetch", async () => {
        // Reject on first call, resolve on second. Bumping cacheVersion
        // re-runs the loadMainRelatedData effect.
        //
        // Note: `getAllItems` is declared outside `Wrapper` so the same
        // vi.fn() reference is reused across renders. `makeCtx` generates
        // fresh stub fns for other context methods on every call, but none
        // of those are in the hook's dep array — only `cacheVersion` is,
        // which is why the bump alone triggers the re-run.
        const getAllItems = vi
            .fn()
            .mockRejectedValueOnce(new Error("main-boom"))
            .mockResolvedValueOnce({
                data: [],
                metadata: { allowed: true },
            });

        let cacheVersion = 0;
        function Wrapper({ children }: { children: ReactNode }) {
            const ctx = makeCtx({ getAllItems, cacheVersion });
            return createElement(
                DashboardDataContext.Provider,
                { value: ctx },
                children,
            );
        }

        const { result, rerender } = renderHook(
            () => useRelatedItemsData(defaultParams),
            { wrapper: Wrapper },
        );
        await waitFor(() => {
            expect(result.current.mainRelatedError).toBe("main-boom");
        });

        // Force effect re-run via cacheVersion dep.
        cacheVersion = 1;
        rerender();
        await waitFor(() => {
            expect(result.current.mainRelatedError).toBe(null);
        });
    });
});
