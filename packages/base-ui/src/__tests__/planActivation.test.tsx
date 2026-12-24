/** PayPal activates a plan a moment after the customer approves it: the picker looks again by itself. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { SelectionGridProps } from "../components/generic/SelectionGrid";
import type { SubscriptionRecord } from "../components/generic/types/selectionGridTypes";

const seen = vi.hoisted(() => ({ grid: null as unknown, mounts: 0 }));
const plans = [
    { _id: "free", name: "Free", price: 0, currency: "USD" },
    { _id: "pro", name: "Pro", price: 20, currency: "USD" },
    { _id: "proArs", name: "Pro", price: 900, currency: "ARS" },
];
vi.mock("@moix197/base-ui", () => ({ LoadingCont: () => null }));
vi.mock("@moix197/dashboard", async () => {
    const React = await import("react");
    return {
        DashboardDataContext: React.createContext({ bulkFetch: vi.fn() }),
        useCategoryStatus: () => ({ phase: "success" }),
        useDashboardData: (category: string, set: (rows: unknown) => void) =>
            React.useEffect(() => set(category === "system.plans" ? plans : []), [category, set]),
    };
});
vi.mock("../components/generic/SelectionGrid", async () => {
    const React = await import("react");
    return {
        SelectionGrid: (props: unknown) => {
            seen.grid = props;
            React.useEffect(() => void seen.mounts++, []);
            return <div>grid</div>;
        },
    };
});

import { SelectionGridRelatedWrapper } from "../components/generic/SelectionGridRelatedWrapper";

const free = { _id: "s1", planId: "free", status: "active" };
const pro = { _id: "s2", planId: "pro", status: "active" };
const reloadData = vi.fn();
const picker = (rows: SubscriptionRecord[]) => (
    <SelectionGridRelatedWrapper
        relatedItemData={rows}
        relatedItem={{ componentProps: { optionsCategory: "system.plans", displayConfig: { currencyField: "currency" } } }}
        activeTenantId="t1"
        reloadData={reloadData}
    />
);
const succeed = (result: object) => act(() => (seen.grid as SelectionGridProps).actionConfig.onSuccess?.(result));
const wait = (seconds: number) => act(() => vi.advanceTimersByTime(seconds * 1000));

beforeEach(() => {
    vi.useFakeTimers();
    reloadData.mockClear();
    seen.mounts = 0;
});
afterEach(() => {
    vi.useRealTimers();
});

describe("the plan picker after PayPal's approval", () => {
    it("looks again until the new plan is active, then stops", () => {
        const { rerender } = render(picker([free]));
        succeed({ data: { id: "I-1" }, awaitsActivation: true });
        expect(reloadData).toHaveBeenCalledTimes(1);

        wait(10);
        expect(reloadData.mock.calls.length).toBeGreaterThan(1);

        rerender(picker([pro]));
        reloadData.mockClear();
        wait(600);
        expect(reloadData).not.toHaveBeenCalled();
    });

    it("gives up when PayPal never activates it, and starts again with the next approval", () => {
        render(picker([free]));
        succeed({ data: { id: "I-1" }, awaitsActivation: true });
        wait(600);
        reloadData.mockClear();
        wait(600);
        expect(reloadData).not.toHaveBeenCalled();

        succeed({ data: { id: "I-2" }, awaitsActivation: true });
        wait(10);
        expect(reloadData.mock.calls.length).toBeGreaterThan(1);
    });

    it("goes on when the list of subscriptions is empty for a moment", () => {
        const { rerender } = render(picker([free]));
        succeed({ data: { id: "I-1" }, awaitsActivation: true });
        rerender(picker([]));
        reloadData.mockClear();
        wait(10);
        expect(reloadData).toHaveBeenCalled();
    });

    it("stops when the picker is closed", () => {
        const { unmount } = render(picker([free]));
        succeed({ data: { id: "I-1" }, awaitsActivation: true });
        unmount();
        reloadData.mockClear();
        wait(60);
        expect(reloadData).not.toHaveBeenCalled();
    });

    it("looks only once after a change that is stored already, such as a scheduled one", () => {
        render(picker([free]));
        succeed({ err: false });
        wait(600);
        expect(reloadData).toHaveBeenCalledTimes(1);
    });

    it("keeps the grid, and so an open window, while it looks again", () => {
        const { rerender } = render(picker([free]));
        expect(screen.getByText("grid")).toBeTruthy();
        const mounted = seen.mounts;
        rerender(picker([{ ...free }]));
        expect(seen.mounts).toBe(mounted);
    });
});
