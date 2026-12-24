import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

type Approve = (data: { orderID: string }, actions: { restart: () => void }) => Promise<void>;
const buttons = vi.hoisted(() => ({ onApprove: null as unknown }));
vi.mock("@paypal/react-paypal-js", () => ({
    usePayPalScriptReducer: () => [{ isResolved: true }],
    PayPalButtons: ({ onApprove }: { onApprove: unknown }) => {
        buttons.onApprove = onApprove;
        return <div data-testid="paypal" />;
    },
}));
vi.mock("../components/buttons/GeneralButtons", () => ({ SolidButton: () => null }));

import { PayPalButton } from "../components/payments/PayPalButton";

const [onSuccess, onError, restart, fetchMock] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
const approve = (answer: unknown) => {
    fetchMock.mockResolvedValueOnce({ json: async () => answer });
    return act(() => (buttons.onApprove as Approve)({ orderID: "O-1" }, { restart }));
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    render(<PayPalButton planId="p" merchantAccountId="m" activeTenant={null} onSuccess={onSuccess} onError={onError} />);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe("PayPalButton after a declined payment", () => {
    it("reopens PayPal when the same order can be paid another way", async () => {
        await approve({ err: true, message: "Declined", data: { retry: "same_order" } });

        expect(restart).toHaveBeenCalledTimes(1);
        expect(onError).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
    });

    it("otherwise says why and keeps the buttons; a later success clears the message", async () => {
        await approve({ err: true, message: "Declined", data: { retry: "new_order" } });

        expect(restart).not.toHaveBeenCalled();
        expect(onError).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("alert").textContent).toBe("Declined");
        expect(screen.getByTestId("paypal")).toBeTruthy();

        await approve({ err: false, message: "ok", data: { invoiceStatus: "paid" } });
        expect(onSuccess).toHaveBeenCalledWith("O-1");
        expect(screen.queryByRole("alert")).toBeNull();
    });
});
