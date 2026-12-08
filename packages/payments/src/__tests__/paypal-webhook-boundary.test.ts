/**
 * PayPalProvider.parseWebhookEvent reads the untrusted body exactly as the
 * untyped code did: a null body throws the property-read TypeError, a
 * non-object body reads as empty, a missing `id` stays undefined (dedup key),
 * and numeric amounts parse like their string form.
 */
import { describe, it, expect } from "vitest";
import { PayPalProvider } from "../providers/paypal";
import { mockGetDataFromDb } from "./fakeDb";

const SYSTEM_TENANT_ID = "64b000000000000000000001";

function makeProvider(): PayPalProvider {
    return new PayPalProvider(
        { pp_client_id: "id", pp_client_secret: "secret" },
        SYSTEM_TENANT_ID,
        "sandbox"
    );
}

function parse(body: unknown) {
    return makeProvider().parseWebhookEvent({}, body, {
        systemTenantId: SYSTEM_TENANT_ID,
        models: {},
        getDataFromDb: mockGetDataFromDb(),
    });
}

describe("PayPalProvider.parseWebhookEvent — untrusted body boundary", () => {
    it.each([null, undefined])("throws the property-read TypeError for a %s body", async (body) => {
        await expect(parse(body)).rejects.toThrow(
            new TypeError(`Cannot read properties of ${body} (reading 'id')`)
        );
    });

    it("reads a non-object body as an empty, ignored event", async () => {
        const event = await parse("not-json-object");
        expect(event).toEqual(
            expect.objectContaining({ type: "ignored", tenantId: SYSTEM_TENANT_ID, providerEventId: undefined })
        );
    });

    it("keeps a missing event id undefined instead of substituting one", async () => {
        const event = await parse({ event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "I-1" } });
        expect(event.providerEventId).toBeUndefined();
        expect(event.providerSubscriptionId).toBe("I-1");
    });

    it("parses a numeric sale amount exactly like its string form", async () => {
        const event = await parse({
            id: "WH-1",
            event_type: "PAYMENT.SALE.COMPLETED",
            resource: { id: "SALE-1", billing_agreement_id: "I-1", amount: { total: 57.5, currency: "USD" } },
        });
        expect(event).toEqual(expect.objectContaining({ amount: 57.5, currency: "USD", captureId: "SALE-1" }));
    });
});

describe("PayPalProvider.parseWebhookEvent — subscription sale refunds", () => {
    it("PAYMENT.SALE.REFUNDED is a refund of the sale (captureId = sale_id)", async () => {
        const event = await parse({ id: "WH-1", event_type: "PAYMENT.SALE.REFUNDED", resource: { id: "REFUND-1", sale_id: "SALE-1" } });
        expect(event).toEqual(expect.objectContaining({ type: "payment.refunded", captureId: "SALE-1" }));
    });

    it("PAYMENT.SALE.REVERSED is a reversal of the sale (captureId = sale id)", async () => {
        const event = await parse({ id: "WH-2", event_type: "PAYMENT.SALE.REVERSED", resource: { id: "SALE-2" } });
        expect(event).toEqual(expect.objectContaining({ type: "payment.reversed", captureId: "SALE-2" }));
    });

    it("PAYMENT.SALE.REVERSED prefers the reversed sale's sale_id over the resource id", async () => {
        const event = await parse({ id: "WH-3", event_type: "PAYMENT.SALE.REVERSED", resource: { id: "REV-1", sale_id: "SALE-3" } });
        expect(event).toEqual(expect.objectContaining({ type: "payment.reversed", captureId: "SALE-3" }));
    });

    it("PAYMENT.SALE.REFUNDED carries this refund's amount and the sale's cumulative refunded total", async () => {
        const event = await parse({
            id: "WH-4",
            event_type: "PAYMENT.SALE.REFUNDED",
            resource: { id: "REFUND-4", sale_id: "SALE-4", amount: { total: "3.00", currency: "USD" }, total_refunded_amount: { value: "5.00", currency: "USD" } },
        });
        expect(event).toEqual(expect.objectContaining({ captureId: "SALE-4", amount: 3, refundedTotal: 5 }));
    });

    it("PAYMENT.CAPTURE.REFUNDED carries the refund amount and seller_payable_breakdown.total_refunded_amount", async () => {
        const event = await parse({
            id: "WH-5",
            event_type: "PAYMENT.CAPTURE.REFUNDED",
            resource: {
                id: "REFUND-5",
                amount: { value: "2.50", currency_code: "USD" },
                seller_payable_breakdown: { total_refunded_amount: { value: "2.50", currency_code: "USD" } },
                links: [{ rel: "up", href: "https://api.paypal.com/v2/payments/captures/CAP-5" }],
            },
        });
        expect(event).toEqual(expect.objectContaining({ captureId: "CAP-5", amount: 2.5, refundedTotal: 2.5 }));
    });

    it("a v1 refund's negative amount (\"-0.15\") is read as its magnitude", async () => {
        const event = await parse({ id: "WH-7", event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "R-7", capture_id: "CAP-7", amount: { total: "-0.15", currency: "USD" } } });
        expect(event).toEqual(expect.objectContaining({ captureId: "CAP-7", amount: 0.15 }));
    });

    it("a refund carries its own refund resource id (partial refunds are keyed by it)", async () => {
        const capture = await parse({ id: "WH-8", event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "REFUND-8", capture_id: "CAP-8" } });
        const completed = await parse({ id: "WH-9", event_type: "PAYMENT.REFUND.COMPLETED", resource: { id: "REFUND-8", capture_id: "CAP-8" } });
        const sale = await parse({ id: "WH-10", event_type: "PAYMENT.SALE.REFUNDED", resource: { id: "REFUND-10", sale_id: "SALE-10" } });
        expect(capture).toEqual(expect.objectContaining({ captureId: "CAP-8", refundId: "REFUND-8" }));
        expect(completed).toEqual(expect.objectContaining({ captureId: "CAP-8", refundId: "REFUND-8" }));
        expect(sale).toEqual(expect.objectContaining({ captureId: "SALE-10", refundId: "REFUND-10" }));
    });

    it("no refund id when the resource id is the refunded payment's own id (fallback)", async () => {
        const event = await parse({ id: "WH-11", event_type: "PAYMENT.SALE.REFUNDED", resource: { id: "SALE-11" } });
        expect(event.captureId).toBe("SALE-11");
        expect(event.refundId).toBeUndefined();
    });

    it("a refund without amounts leaves them undefined (treated as a full refund)", async () => {
        const event = await parse({ id: "WH-6", event_type: "PAYMENT.SALE.REFUNDED", resource: { id: "REFUND-6", sale_id: "SALE-6" } });
        expect(event.amount).toBeUndefined();
        expect(event.refundedTotal).toBeUndefined();
    });
});
