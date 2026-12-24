import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

// Mock `@moix197/base-ui` for the same reason as useCategoryStatus.test.ts /
// useWidgetData.test.ts: the real barrel transitively imports modules that
// don't resolve in vitest.
vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    postCall: vi.fn(),
    mergeObjects: (a: object | null | undefined, b: object | null | undefined) => ({
        ...(a || {}),
        ...(b || {}),
    }),
}));

import { useRelatedItemsData } from "../hooks/useRelatedItemsData";
import type { UseRelatedItemsDataParams } from "../hooks/useRelatedItemsData";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import type { DashboardContextValue } from "../providers/DashboardDataContextProvider";
import type { GetAllItemsFn } from "../types/dashboard.types";
import { makeContextValue } from "./testContext";

type CtxOverrides = Partial<DashboardContextValue>;

function makeCtx(overrides: CtxOverrides = {}): DashboardContextValue {
    return makeContextValue({
        activeUserTenant: {
            _id: "ut1",
            userId: "u1",
            tenantId: "t1",
            role: "member",
        },
        ...overrides,
    });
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

describe("useRelatedItemsData: a read that failed without an exception", () => {
    it.each([["general", "mainRelatedData", "tasks"], ["notes", "regularTabData", "notes"]] as const)("keeps the rows of %s, but never those of another record", async (activeTab, where, name) => {
        const rows = [{ _id: "r1" }];
        const getAllItems = vi.fn<GetAllItemsFn>().mockResolvedValueOnce({ data: rows, metadata: { allowed: true } }).mockResolvedValue(undefined);
        const ctx = makeCtx({ getAllItems });
        const { result, rerender } = renderHook((props: UseRelatedItemsDataParams) => useRelatedItemsData(props), {
            wrapper: wrapperFor(ctx),
            initialProps: { ...defaultParams, activeTab },
        });
        await waitFor(() => expect(result.current[where][name]).toEqual(rows));

        rerender({ ...defaultParams, activeTab, parentItemData: { _id: "p1", changed: true } });
        await waitFor(() => expect(getAllItems).toHaveBeenCalledTimes(2));
        await act(async () => {});
        expect(result.current[where][name]).toEqual(rows);

        rerender({ ...defaultParams, activeTab, parentItemId: "p2", parentItemData: { _id: "p2" } });
        await waitFor(() => expect(result.current[where][name]).toEqual([]));
    });
});

describe("useRelatedItemsData — error handling", () => {
    it("sets mainRelatedError when getAllItems rejects for a showAtMain item", async () => {
        const getAllItems = vi.fn<GetAllItemsFn>().mockRejectedValue(new Error("main-boom"));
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
        const getAllItems = vi.fn<GetAllItemsFn>().mockRejectedValue(new Error("tab-boom"));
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
        const getAllItems = vi.fn<GetAllItemsFn>().mockRejectedValue(new Error("main-boom"));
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
        const getAllItems = vi.fn<GetAllItemsFn>().mockRejectedValue(new Error("tab-boom"));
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
        const getAllItems = vi.fn<GetAllItemsFn>().mockRejectedValue(new Error("main-boom"));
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

describe("useRelatedItemsData — a load replaced by a newer one", () => {
    const rows = [{ _id: "new" }];

    it.each([
        ["general", "mainRelatedData", "isLoadingMainRelated", "tasks"],
        ["notes", "regularTabData", "isLoadingRegularTab", "notes"],
    ] as const)("ignores the late answer of the old load (%s)", async (activeTab, data, loading, category) => {
        const answers: Array<(rows: Array<{ _id: string }>) => void> = [];
        const getAllItems = vi.fn<GetAllItemsFn>(
            () => new Promise((resolve) => answers.push((value) => resolve({ data: value, metadata: { allowed: true } }))),
        );
        let cacheVersion = 0;
        const wrapper = ({ children }: { children: ReactNode }) =>
            createElement(DashboardDataContext.Provider, { value: makeCtx({ getAllItems, cacheVersion }) }, children);
        const { result, rerender } = renderHook(() => useRelatedItemsData({ ...defaultParams, activeTab }), { wrapper });
        cacheVersion = 1;
        rerender();

        await act(async () => answers[1]?.(rows));
        await act(async () => answers[0]?.([]));
        expect(result.current[data][category]).toEqual(rows);
        expect(result.current[loading]).toBe(false);
    });
});
