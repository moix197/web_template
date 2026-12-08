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
});
