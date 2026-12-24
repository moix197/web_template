/**
 * What a PayPal capture call proves. PayPal's documentation: an order with
 * intent CAPTURE is captured once (ORDER_ALREADY_CAPTURED), INSTRUMENT_DECLINED
 * lets the buyer choose another way to pay, a reversed order answers 404.
 */
import paypal from "@paypal/checkout-server-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaptureRejectedError, OrderNotFoundError } from "../helpers/captureErrors";
import { PayPalProvider } from "../providers/paypal";

const provider = new PayPalProvider({ pp_client_id: "id", pp_client_secret: "secret" }, "t1", "sandbox");
const execute = vi.spyOn(paypal.core.PayPalHttpClient.prototype, "execute");

/** The SDK's HttpError: the JSON answer is its message. */
function httpError(statusCode: number, issue: string, name = "UNPROCESSABLE_ENTITY"): Error {
    return Object.assign(new Error(JSON.stringify({ name, details: [{ issue }] })), { statusCode });
}
const order = (captureStatus?: string, status = "COMPLETED") => ({
    result: {
        id: "O-1",
        status,
        purchase_units: [{
            payments: captureStatus
                ? { captures: [{ id: "CAP-1", status: captureStatus, amount: { value: "57.00", currency_code: "USD" } }] }
                : undefined,
        }],
    },
});

beforeEach(() => {
    execute.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.mocked(console.error).mockRestore());

describe("capturePayment errors", () => {
    it("a declined instrument: refused, the same order can be tried again", async () => {
        execute.mockRejectedValue(httpError(422, "INSTRUMENT_DECLINED"));
        const error = await provider.capturePayment("O-1").catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CaptureRejectedError);
        expect(error).toMatchObject({ sameOrderCanRetry: true });
    });

    it.each([
        [httpError(422, "MAX_NUMBER_OF_PAYMENT_ATTEMPTS_EXCEEDED")],
        [httpError(422, "PAYER_CANNOT_PAY")],
        [httpError(404, "INVALID_RESOURCE_ID", "RESOURCE_NOT_FOUND")],
    ])("refused for good (%#)", async (failure) => {
        execute.mockRejectedValue(failure);
        await expect(provider.capturePayment("O-1")).rejects.toMatchObject({ name: "CaptureRejectedError", sameOrderCanRetry: false });
    });

    it.each([
        ["already captured", httpError(422, "ORDER_ALREADY_CAPTURED")],
        ["another call in progress", httpError(409, "PREVIOUS_REQUEST_IN_PROGRESS", "RESOURCE_CONFLICT")],
        ["PayPal's own failure", httpError(500, "INTERNAL_SERVICE_ERROR", "INTERNAL_SERVER_ERROR")],
        ["no answer", new Error("Request timed out")],
    ])("%s: not a refusal, the money may have moved", async (_label, failure) => {
        execute.mockRejectedValue(failure);
        const error = await provider.capturePayment("O-1").catch((e: unknown) => e);
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(CaptureRejectedError);
    });
});

describe("capturePayment answers", () => {
    it("reads the capture", async () => {
        execute.mockResolvedValue(order("COMPLETED"));
        expect(await provider.capturePayment("O-1")).toEqual({ captureId: "CAP-1", status: "paid", amount: 57, currency: "USD" });
    });

    it("completed without naming the capture: outcome unknown, never a payment of 0", async () => {
        execute.mockResolvedValue(order(undefined, "COMPLETED"));
        const error = await provider.capturePayment("O-1").catch((e: unknown) => e);
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(CaptureRejectedError);
    });
});

describe("findCapture", () => {
    it.each([
        ["COMPLETED", "paid"],
        ["PENDING", "pending"],
        ["DECLINED", "failed"],
        ["REFUNDED", "refunded"],
        ["PARTIALLY_REFUNDED", "paid"],
    ])("a %s capture is %s", async (captureStatus, status) => {
        execute.mockResolvedValue(order(captureStatus));
        expect(await provider.findCapture("O-1")).toEqual({ captureId: "CAP-1", status, amount: 57, currency: "USD" });
    });

    it("an approved order was not captured; one it does not know is told apart", async () => {
        execute.mockResolvedValueOnce(order(undefined, "APPROVED"));
        expect(await provider.findCapture("O-1")).toBeNull();
        execute.mockRejectedValueOnce(httpError(404, "INVALID_RESOURCE_ID"));
        await expect(provider.findCapture("O-1")).rejects.toBeInstanceOf(OrderNotFoundError);
    });

    it("never says 'not captured' when it cannot know", async () => {
        execute.mockResolvedValueOnce(order(undefined, "COMPLETED"));
        await expect(provider.findCapture("O-1")).rejects.toThrow("names no capture");
        execute.mockRejectedValueOnce(httpError(401, "", "AUTHENTICATION_FAILURE"));
        await expect(provider.findCapture("O-1")).rejects.toThrow("Failed to get PayPal order");
    });
});
