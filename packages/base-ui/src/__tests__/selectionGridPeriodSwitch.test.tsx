import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@moix197/notifications", () => ({
    useNotificationActions: () => ({ showNotification: vi.fn() }),
    notificationFromResponse: (value: unknown) => value,
}));
vi.mock("@moix197/base-ui", () => ({ LoadingCont: () => null }));
vi.mock("../components/payments/PayPalButton", () => ({ PayPalButton: () => null }));

import { SelectionGrid } from "../components/generic/SelectionGrid";
import { computeItemState } from "../components/generic/utils/computeItemState";
import type { GridItem, SubscriptionRecord } from "../components/generic/types/selectionGridTypes";

const displayConfig = { titleField: "name", priceField: "price" };
const actionConfig = { endpoint: "/api/payments/subscription", actionLabel: "Choose plan", payload: () => ({}) };
const active: SubscriptionRecord = { _id: "s1", planId: "m1", price: 10, interval: "month", status: "active" };
const monthlyPro: GridItem = { _id: "m2", name: "Monthly Pro", price: 30, interval: "month" };
const yearly: GridItem = { _id: "y1", name: "Yearly", price: 100, interval: "year" };

function stateOf(item: GridItem, context: Partial<Parameters<typeof computeItemState>[3]> = {}) {
    return computeItemState(item, displayConfig, actionConfig, {
        activeSubscription: active,
        resolvedCurrentItem: active,
        priceField: "price",
        ...context,
    });
}

describe("plans billed with another period than the current paid plan", () => {
    it("are blocked, also while an old checkout for them is still open", () => {
        expect(stateOf(yearly).state.type).toBe("period_switch_blocked");
        expect(stateOf(yearly).button.disabled).toBe(true);
        const pendingSubscriptions = [{ _id: "p1", planId: "y1", approvalUrl: "https://pay.test" }];
        expect(stateOf(yearly, { pendingSubscriptions }).state.type).toBe("period_switch_blocked");
    });

    it("an open checkout for the other period doesn't block going back to the free plan", () => {
        const free: GridItem = { _id: "f", name: "Free", price: 0, interval: "unlimited" };
        const open = { _id: "p1", planId: "y1", price: 100, approvalUrl: "https://pay.test" };
        expect(stateOf(free, { pendingSubscriptions: [{ ...open, interval: "year" }] }).state.type).toBe("downgrade");
        expect(stateOf(free, { pendingSubscriptions: [{ ...open, interval: "month" }] }).state.type).toBe("downgrade_blocked");
    });

    it("leave the same period, the free plan and a scheduled change usable", () => {
        expect(stateOf(monthlyPro).state.type).toBe("available");
        expect(stateOf({ _id: "f", name: "Free", price: 0, interval: "unlimited" }).state.type).toBe("downgrade");
        expect(stateOf(yearly, { scheduledSubscription: { _id: "x", planId: "y1" } }).state.type).toBe("scheduled");
    });

    it("are available from a free plan", () => {
        const free = { ...active, price: 0, interval: "unlimited" };
        expect(stateOf(yearly, { activeSubscription: free, resolvedCurrentItem: free }).state.type).toBe("available");
    });

    it("say plainly that the switch is not available yet", () => {
        render(
            <SelectionGrid
                items={[monthlyPro, yearly]}
                currentItem={active}
                activeSubscription={active}
                displayConfig={displayConfig}
                actionConfig={actionConfig}
            />,
        );
        expect(screen.getByRole("button", { name: "Not available yet" })).toHaveProperty("disabled", true);
        expect(screen.getByText("Switching between monthly and yearly billing isn't available yet.")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Choose plan" })).toHaveProperty("disabled", false);
    });
});
