import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({ getDataFromDb: vi.fn(), addItemToDb: vi.fn(), updateItemFromDb: vi.fn() }));
const payments = vi.hoisted(() => ({
    verifyWebhookSignature: vi.fn(),
    isWebhookEventStale: vi.fn(),
    claimWebhookEvent: vi.fn(),
    releaseWebhookEvent: vi.fn(),
    updateSubscriptionFromWebhook: vi.fn(),
    findMercadoPagoAccountBySignature: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", async () => {
    const { apiHandler } = await import("@moix197/next-ui");
    return { customApiHandler: apiHandler };
});
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/models/ProcessedWebhookEvent.model", () => ({ default: {} }));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/db/server", () => db);
vi.mock("@moix197/payments/server", () => ({
    ...payments,
    PayPalProvider: class {
        verifyWebhookSignature = payments.verifyWebhookSignature;
        mapPaymentStatus = vi.fn();
    },
    MercadoPagoProvider: class {},
    processPaymentWebhook: vi.fn(),
    parsePaymentReference: vi.fn(),
    createRecurringInvoiceAndTransaction: vi.fn(),
    updateTenantStatusFromPlan: vi.fn(),
    parseExternalReference: vi.fn(),
    getMercadoPagoWebhookSecret: vi.fn(),
    MERCADOPAGO_NOTIFICATION_TENANT_PARAM: "tenantId",
}));

import { POST as mercadoPagoPOST } from "../app/api/webhooks/mercadopago/route";
import { POST as payPalPOST } from "../app/api/webhooks/paypal/route";

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("POST /api/webhooks/mercadopago early acknowledgement", () => {
    const post = (query: string, body: unknown) =>
        mercadoPagoPOST(
            new Request(`http://localhost/api/webhooks/mercadopago${query}`, { method: "POST", body: JSON.stringify(body) })
        );

    it.each([
        ["an IPN delivery without data.id", "?topic=merchant_order&id=1", { topic: "merchant_order" }],
        ["a non-payment event", "?data.id=123", { type: "plan", data: { id: "123" } }],
    ])("returns 200 ignored for %s without DB or signature work", async (_label, query, body) => {
        const res = await post(query, body);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ err: false, status: "ignored" });
        expect(db.getDataFromDb).not.toHaveBeenCalled();
        expect(payments.findMercadoPagoAccountBySignature).not.toHaveBeenCalled();
    });

    it("rejects a payment event with an invalid signature (401)", async () => {
        db.getDataFromDb.mockResolvedValue([]);
        payments.findMercadoPagoAccountBySignature.mockReturnValue(null);
        vi.spyOn(console, "warn").mockImplementation(() => {});

        const res = await post("?data.id=123", { type: "payment", action: "payment.updated", data: { id: "123" } });

        expect(res.status).toBe(401);
    });
});

describe("POST /api/webhooks/paypal failure handling", () => {
    const EVENT = {
        id: "WH-1",
        create_time: new Date().toISOString(),
        event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
        resource: { id: "I-SUB" },
    };
    const post = () => payPalPOST(new Request("http://localhost/api/webhooks/paypal", { method: "POST", body: JSON.stringify(EVENT) }));

    beforeEach(() => {
        vi.stubEnv("PAYPAL_WEBHOOK_ID", "wh-id");
        vi.stubEnv("SYSTEM_TENANT_ID", "64b000000000000000000001");
        db.getDataFromDb.mockResolvedValue([{ credentials: {}, mode: "sandbox" }]);
        payments.verifyWebhookSignature.mockResolvedValue(true);
        payments.isWebhookEventStale.mockReturnValue(false);
        payments.claimWebhookEvent.mockResolvedValue(true);
        payments.releaseWebhookEvent.mockResolvedValue(undefined);
    });

    it("releases the claim and returns 500 when processing fails after claiming, so PayPal retries", async () => {
        payments.updateSubscriptionFromWebhook.mockRejectedValue(new Error("db down"));

        const res = await post();

        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ err: true, message: "Webhook processing failed" });
        expect(payments.releaseWebhookEvent).toHaveBeenCalledWith(
            expect.objectContaining({ provider: "paypal", eventId: "WH-1" })
        );
    });

    it("still returns 500 when releasing the claim also fails", async () => {
        payments.updateSubscriptionFromWebhook.mockRejectedValue(new Error("db down"));
        payments.releaseWebhookEvent.mockRejectedValue(new Error("release failed"));

        expect((await post()).status).toBe(500);
    });

    it("returns 200 with an error body (no retry) when failing before the claim", async () => {
        db.getDataFromDb.mockRejectedValue(new Error("lookup failed"));

        const res = await post();

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(expect.objectContaining({ status: "error" }));
        expect(payments.claimWebhookEvent).not.toHaveBeenCalled();
        expect(payments.releaseWebhookEvent).not.toHaveBeenCalled();
    });

    it("acknowledges duplicates without processing", async () => {
        payments.claimWebhookEvent.mockResolvedValue(false);

        const res = await post();

        expect(await res.json()).toEqual(expect.objectContaining({ status: "duplicate" }));
        expect(payments.updateSubscriptionFromWebhook).not.toHaveBeenCalled();
    });
});
