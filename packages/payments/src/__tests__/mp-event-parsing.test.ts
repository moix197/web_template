/**
 * Unit tests for MercadoPagoProvider.parseWebhookEvent (Phase 5).
 *
 * All MP API GET calls (PreApproval.get, Payment.get, Invoice.get) are mocked via vi.mock
 * so no live network call is made. Fixture data matches the expected MP v2
 * API response shapes derived from the SDK types.
 *
 * VALIDATE fixture shapes against real MP sandbox responses in Phase 8.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MercadoPagoProvider } from "../providers/mercadopago";

// ==================== MP SDK Mocks ====================

// Mock the mercadopago SDK module so no real HTTP calls are made.
// We intercept PreApproval.get and Payment.get.

const mockPreApprovalGet = vi.fn();
const mockPaymentGet = vi.fn();
const mockChargeGet = vi.fn();

vi.mock("mercadopago", () => {
    // Constructible classes (not arrow functions) so `new` works correctly.
    class MockMercadoPagoConfig {
        accessToken: string;
        constructor(_config?: { accessToken?: string }) {
            this.accessToken = _config?.accessToken ?? "";
        }
    }
    class MockPreApproval {
        get = mockPreApprovalGet;
        create = vi.fn();
        update = vi.fn();
    }
    class MockPreApprovalPlan {
        create = vi.fn();
        get = vi.fn();
    }
    class MockPayment {
        get = mockPaymentGet;
    }
    // The SDK calls a subscription charge (/authorized_payments/{id}) an invoice.
    class MockInvoice {
        get = mockChargeGet;
    }
    class MockPreference {
        create = vi.fn();
    }
    return {
        MercadoPagoConfig: MockMercadoPagoConfig,
        PreApproval: MockPreApproval,
        PreApprovalPlan: MockPreApprovalPlan,
        Payment: MockPayment,
        Invoice: MockInvoice,
        Preference: MockPreference,
    };
});

// ==================== Constants ====================

const SYSTEM_TENANT_ID = "697c1e5fd8397dab11aac601";
const SUBSCRIPTION_MONGO_ID = "507f1f77bcf86cd799439011";
const EXTERNAL_REFERENCE = `${SYSTEM_TENANT_ID}:${SUBSCRIPTION_MONGO_ID}`;
const PREAPPROVAL_ID = "2c938084726fca480172750000000001";
const PAYMENT_ID_NUM = 1111222233334444;
const PAYMENT_ID_STR = String(PAYMENT_ID_NUM);

function makeProvider(): MercadoPagoProvider {
    return new MercadoPagoProvider(
        {
            mp_access_token: "APP_USR-test-token",
            mp_webhook_secret: "test-secret",
        },
        SYSTEM_TENANT_ID,
        "sandbox"
    );
}

const CHARGE_ID = "6114264375";
const chargeBody = { type: "subscription_authorized_payment", data: { id: CHARGE_ID } };

/** GET /authorized_payments/{id}: a charge whose payment has `paymentStatus`. */
function makeCharge(paymentStatus: string, overrides: Record<string, unknown> = {}) {
    return {
        id: CHARGE_ID,
        status: "processed",
        preapproval_id: PREAPPROVAL_ID,
        transaction_amount: "1500.00",
        currency_id: "ARS",
        external_reference: EXTERNAL_REFERENCE,
        last_modified: "2026-01-01T00:00:00.000-03:00",
        payment: { id: PAYMENT_ID_NUM, status: paymentStatus, status_detail: "" },
        ...overrides,
    };
}

function makeDeps() {
    return {
        systemTenantId: SYSTEM_TENANT_ID,
        models: {},
        getDataFromDb: vi.fn(),
    };
}

// ==================== Tests ====================

describe("MercadoPagoProvider.parseWebhookEvent", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("subscription_preapproval — authorized → subscription.activated", () => {
        it("returns subscription.activated with correct subscriptionId and stable providerEventId", async () => {
            const provider = makeProvider();
            const deps = makeDeps();

            // Mock PreApproval.get returning authorized status with external_reference
            mockPreApprovalGet.mockResolvedValueOnce({
                id: PREAPPROVAL_ID,
                status: "authorized",
                external_reference: EXTERNAL_REFERENCE,
                api_response: { status: 200, headers: [] },
            });

            const body = {
                type: "subscription_preapproval",
                data: { id: PREAPPROVAL_ID },
            };

            const event = await provider.parseWebhookEvent({}, body, deps);

            expect(event.type).toBe("subscription.activated");
            expect(event.tenantId).toBe(SYSTEM_TENANT_ID);
            // providerEventId is keyed on data.id (+ fetched status / last update)
            expect(event.providerEventId?.startsWith(`${PREAPPROVAL_ID}:`)).toBe(true);
            expect(event.providerSubscriptionId).toBe(PREAPPROVAL_ID);
            expect(event.subscriptionId).toBe(SUBSCRIPTION_MONGO_ID);
            expect(event.raw).toBe(body);

            // PreApproval.get called exactly once with the right id
            expect(mockPreApprovalGet).toHaveBeenCalledTimes(1);
            expect(mockPreApprovalGet).toHaveBeenCalledWith(
                expect.objectContaining({ id: PREAPPROVAL_ID })
            );
        });

        it("providerEventId is the data.id from the webhook body (stable across retries)", async () => {
            const provider = makeProvider();
            const deps = makeDeps();
            const differentPreApprovalId = "different-preapproval-id";

            mockPreApprovalGet.mockResolvedValueOnce({
                id: differentPreApprovalId,
                status: "authorized",
                external_reference: EXTERNAL_REFERENCE,
                api_response: { status: 200, headers: [] },
            });

            const body = { type: "subscription_preapproval", data: { id: PREAPPROVAL_ID } };
            const event = await provider.parseWebhookEvent({}, body, deps);

            // providerEventId is keyed on body.data.id, NOT on the fetched preapproval.id
            expect(event.providerEventId?.startsWith(`${PREAPPROVAL_ID}:`)).toBe(true);
        });
    });

    describe("subscription_preapproval — cancelled → subscription.cancelled", () => {
        it("returns subscription.cancelled", async () => {
            const provider = makeProvider();

            mockPreApprovalGet.mockResolvedValueOnce({
                id: "2c938084726fca480172750000000002",
                status: "cancelled",
                external_reference: EXTERNAL_REFERENCE,
                api_response: { status: 200, headers: [] },
            });

            const body = {
                type: "subscription_preapproval",
                data: { id: "2c938084726fca480172750000000002" },
            };

            const event = await provider.parseWebhookEvent({}, body, makeDeps());
            expect(event.type).toBe("subscription.cancelled");
            expect(event.providerEventId?.startsWith(`${"2c938084726fca480172750000000002"}:`)).toBe(true);
        });
    });

    describe("subscription_preapproval — paused → subscription.suspended", () => {
        it("returns subscription.suspended", async () => {
            const provider = makeProvider();

            mockPreApprovalGet.mockResolvedValueOnce({
                id: "2c938084726fca480172750000000003",
                status: "paused",
                external_reference: EXTERNAL_REFERENCE,
                api_response: { status: 200, headers: [] },
            });

            const body = {
                type: "subscription_preapproval",
                data: { id: "2c938084726fca480172750000000003" },
            };

            const event = await provider.parseWebhookEvent({}, body, makeDeps());
            expect(event.type).toBe("subscription.suspended");
        });
    });

    describe("subscription_authorized_payment → subscription.payment_completed", () => {
        it("reads the charge (not a payment) and returns its amount, currency and payment id", async () => {
            mockChargeGet.mockResolvedValueOnce(makeCharge("approved"));

            const event = await makeProvider().parseWebhookEvent({}, chargeBody, makeDeps());

            expect(event).toEqual(expect.objectContaining({
                type: "subscription.payment_completed",
                tenantId: SYSTEM_TENANT_ID,
                referenceTenantId: SYSTEM_TENANT_ID,
                subscriptionId: SUBSCRIPTION_MONGO_ID,
                captureId: PAYMENT_ID_STR,
                amount: 1500,
                currency: "ARS",
            }));
            expect(mockChargeGet).toHaveBeenCalledWith(expect.objectContaining({ id: CHARGE_ID }));
            expect(mockPaymentGet).not.toHaveBeenCalled();
        });

        it("a paid charge keeps one key when it is modified again; each failed attempt has its own", async () => {
            const keyOf = async (status: string, last_modified: string) => {
                mockChargeGet.mockResolvedValueOnce(makeCharge(status, { last_modified }));
                return (await makeProvider().parseWebhookEvent({}, chargeBody, makeDeps())).providerEventId;
            };
            expect(await keyOf("approved", "A")).toBe(await keyOf("approved", "B"));
            expect(await keyOf("rejected", "A")).not.toBe(await keyOf("rejected", "B"));
            expect(await keyOf("approved", "A")).not.toBe(await keyOf("refunded", "A"));
        });

        it.each([
            ["another system's reference", 23546246234],
            ["no reference", undefined],
        ])("%s: linked by the subscription id of the charge", async (_label, external_reference) => {
            mockChargeGet.mockResolvedValueOnce(makeCharge("approved", { external_reference }));
            const event = await makeProvider().parseWebhookEvent({}, chargeBody, makeDeps());
            expect(event.providerSubscriptionId).toBe(PREAPPROVAL_ID);
            expect(event.subscriptionId).toBeUndefined();
        });
    });

    describe("payment — rejected proration → subscription.payment_failed", () => {
        it("returns subscription.payment_failed with resolved subscriptionId for a rejected :proration payment", async () => {
            const provider = makeProvider();

            // A one-off proration Preference payment that MP rejected.
            // external_reference ends in ":proration" so it is our event; status
            // is "rejected" (not "approved") → must map to payment_failed.
            mockPaymentGet.mockResolvedValueOnce({
                id: PAYMENT_ID_NUM,
                status: "rejected",
                transaction_amount: 50.0,
                currency_id: "ARS",
                external_reference: `${EXTERNAL_REFERENCE}:proration`,
                api_response: { status: 200, headers: [] },
            });

            const body = { type: "payment", data: { id: PAYMENT_ID_STR } };
            const event = await provider.parseWebhookEvent({}, body, makeDeps());

            expect(event.type).toBe("subscription.payment_failed");
            expect(event.tenantId).toBe(SYSTEM_TENANT_ID);
            expect(event.subscriptionId).toBe(SUBSCRIPTION_MONGO_ID);
            // providerEventId = payment's id (stringified) — stable across retries
            expect(event.providerEventId?.startsWith(`${PAYMENT_ID_STR}:`)).toBe(true);
            // No providerSubscriptionId on the proration one-off path — the
            // dispatcher resolves the subscription by our MongoDB _id.
            expect(event.providerSubscriptionId).toBeUndefined();
            expect(event.amount).toBe(50.0);
            expect(event.currency).toBe("ARS");

            expect(mockPaymentGet).toHaveBeenCalledTimes(1);
            expect(mockPaymentGet).toHaveBeenCalledWith(
                expect.objectContaining({ id: PAYMENT_ID_STR })
            );
        });
    });

    describe("recurring refund / chargeback → refund handling (not a failure)", () => {
        it.each([
            ["refunded", "payment.refunded"],
            ["charged_back", "payment.reversed"],
        ])("a %s recurring charge maps to %s against that charge", async (status, type) => {
            const provider = makeProvider();
            mockChargeGet.mockResolvedValueOnce(makeCharge(status));
            const body = chargeBody;
            const event = await provider.parseWebhookEvent({}, body, makeDeps());
            expect(event).toEqual(expect.objectContaining({ type, captureId: PAYMENT_ID_STR }));
        });

        it("a rejected proration payment carries chargeKind: proration", async () => {
            const provider = makeProvider();
            mockPaymentGet.mockResolvedValueOnce({
                id: PAYMENT_ID_NUM,
                status: "rejected",
                transaction_amount: 50.0,
                currency_id: "ARS",
                external_reference: `${EXTERNAL_REFERENCE}:proration`,
                api_response: { status: 200, headers: [] },
            });
            const event = await provider.parseWebhookEvent({}, { type: "payment", data: { id: PAYMENT_ID_STR } }, makeDeps());
            expect(event).toEqual(expect.objectContaining({ type: "subscription.payment_failed", chargeKind: "proration" }));
        });
    });

    describe("unsettled payment statuses are not failures", () => {
        it.each(["pending", "in_process", "authorized"])("a %s :proration payment is ignored (not payment_failed)", async (status) => {
            const provider = makeProvider();
            mockPaymentGet.mockResolvedValueOnce({
                id: PAYMENT_ID_NUM,
                status,
                transaction_amount: 50.0,
                currency_id: "ARS",
                external_reference: `${EXTERNAL_REFERENCE}:proration`,
                api_response: { status: 200, headers: [] },
            });
            const event = await provider.parseWebhookEvent({}, { type: "payment", data: { id: PAYMENT_ID_STR } }, makeDeps());
            expect(event.type).toBe("ignored");
        });

        it.each(["pending", "in_process"])("a %s recurring charge is ignored (neither completed nor failed)", async (status) => {
            const provider = makeProvider();
            mockChargeGet.mockResolvedValueOnce(makeCharge(status));
            const body = chargeBody;
            const event = await provider.parseWebhookEvent({}, body, makeDeps());
            expect(event.type).toBe("ignored");
        });

        it.each(["rejected", "cancelled"])("a %s :proration payment is still payment_failed", async (status) => {
            const provider = makeProvider();
            mockPaymentGet.mockResolvedValueOnce({
                id: PAYMENT_ID_NUM,
                status,
                transaction_amount: 50.0,
                currency_id: "ARS",
                external_reference: `${EXTERNAL_REFERENCE}:proration`,
                api_response: { status: 200, headers: [] },
            });
            const event = await provider.parseWebhookEvent({}, { type: "payment", data: { id: PAYMENT_ID_STR } }, makeDeps());
            expect(event.type).toBe("subscription.payment_failed");
        });
    });

    describe("payment — status refunded → payment.refunded", () => {
        it("returns payment.refunded with captureId = stablePaymentId for a refunded payment", async () => {
            const provider = makeProvider();
            const REFUND_PAYMENT_ID = 2222333344445555;
            const REFUND_PAYMENT_ID_STR = String(REFUND_PAYMENT_ID);

            mockPaymentGet.mockResolvedValueOnce({
                id: REFUND_PAYMENT_ID,
                status: "refunded",
                transaction_amount: 1500.0,
                currency_id: "ARS",
                external_reference: EXTERNAL_REFERENCE,
            });

            const body = {
                type: "payment",
                data: { id: REFUND_PAYMENT_ID_STR },
            };

            const event = await provider.parseWebhookEvent({}, body, makeDeps());

            expect(event.type).toBe("payment.refunded");
            expect(event.tenantId).toBe(SYSTEM_TENANT_ID);
            expect(event.providerEventId?.startsWith(`${REFUND_PAYMENT_ID_STR}:`)).toBe(true);
            expect(event.captureId).toBe(REFUND_PAYMENT_ID_STR);
            // No subscriptionId on refund events — dispatcher resolves from transaction
            expect(event.subscriptionId).toBeUndefined();

            expect(mockPaymentGet).toHaveBeenCalledTimes(1);
            expect(mockPaymentGet).toHaveBeenCalledWith(
                expect.objectContaining({ id: REFUND_PAYMENT_ID_STR })
            );
        });

        it("refund event does NOT require :proration suffix in external_reference", async () => {
            const provider = makeProvider();

            // Payment has NO :proration suffix but status is refunded → still payment.refunded
            mockPaymentGet.mockResolvedValueOnce({
                id: 9999001,
                status: "refunded",
                transaction_amount: 100,
                currency_id: "ARS",
                external_reference: `${SYSTEM_TENANT_ID}:some-sub-id`, // no :proration
            });

            const body = { type: "payment", data: { id: "pay-refund-no-proration" } };
            const event = await provider.parseWebhookEvent({}, body, makeDeps());

            expect(event.type).toBe("payment.refunded");
            // The fetched Payment's reference names the owning tenant for the dispatcher.
            expect(event.paymentReference).toBe(`${SYSTEM_TENANT_ID}:some-sub-id`);
        });
    });

    it("a partly refunded :proration payment is still the payment, with what was refunded", async () => {
        const payment = {
            id: 4444, status: "approved", transaction_amount: 700, currency_id: "ARS",
            external_reference: `${EXTERNAL_REFERENCE}:proration`,
        };
        mockPaymentGet
            .mockResolvedValueOnce({ ...payment, transaction_amount_refunded: 300, refunds: [{ amount: 200 }, { amount: 100 }] })
            .mockResolvedValueOnce(payment);
        const parse = () => makeProvider().parseWebhookEvent({}, { type: "payment", data: { id: "4444" } }, makeDeps());

        const refunded = await parse();
        expect(refunded).toEqual(expect.objectContaining({
            type: "subscription.payment_completed", captureId: "4444", amount: 700, refunded: { amount: 100, total: 300 },
        }));
        const plain = await parse();
        expect(plain.refunded).toBeUndefined();
        expect(plain.providerEventId).not.toBe(refunded.providerEventId);
    });

    describe("payment — status charged_back → payment.reversed", () => {
        it("returns payment.reversed with captureId = stablePaymentId for a charged-back payment", async () => {
            const provider = makeProvider();
            const CB_PAYMENT_ID = 3333444455556666;
            const CB_PAYMENT_ID_STR = String(CB_PAYMENT_ID);

            mockPaymentGet.mockResolvedValueOnce({
                id: CB_PAYMENT_ID,
                status: "charged_back",
                transaction_amount: 1500.0,
                currency_id: "ARS",
                external_reference: EXTERNAL_REFERENCE,
            });

            const body = {
                type: "payment",
                data: { id: CB_PAYMENT_ID_STR },
            };

            const event = await provider.parseWebhookEvent({}, body, makeDeps());

            expect(event.type).toBe("payment.reversed");
            expect(event.tenantId).toBe(SYSTEM_TENANT_ID);
            expect(event.paymentReference).toBe(EXTERNAL_REFERENCE);
            expect(event.providerEventId?.startsWith(`${CB_PAYMENT_ID_STR}:`)).toBe(true);
            expect(event.captureId).toBe(CB_PAYMENT_ID_STR);
            // No subscriptionId — dispatcher resolves from transaction
            expect(event.subscriptionId).toBeUndefined();

            expect(mockPaymentGet).toHaveBeenCalledTimes(1);
            expect(mockPaymentGet).toHaveBeenCalledWith(
                expect.objectContaining({ id: CB_PAYMENT_ID_STR })
            );
        });
    });

    describe("subscription_authorized_payment — rejected → subscription.payment_failed", () => {
        it.each(["recycling", "processed"])("a rejected payment of a %s charge is a failure", async (status) => {
            mockChargeGet.mockResolvedValueOnce(makeCharge("rejected", { status }));

            const event = await makeProvider().parseWebhookEvent({}, chargeBody, makeDeps());

            expect(event).toEqual(expect.objectContaining({
                type: "subscription.payment_failed",
                tenantId: SYSTEM_TENANT_ID,
                subscriptionId: SUBSCRIPTION_MONGO_ID,
                amount: 1500,
                currency: "ARS",
                occurredAt: "2026-01-01T00:00:00.000-03:00",
            }));
            expect(event.captureId).toBeUndefined();
        });

        it("a charge without a payment yet is ignored", async () => {
            mockChargeGet.mockResolvedValueOnce(makeCharge("", { status: "scheduled", payment: undefined }));
            expect((await makeProvider().parseWebhookEvent({}, chargeBody, makeDeps())).type).toBe("ignored");
        });
    });

    describe("unknown event types → ignored", () => {
        it("returns ignored for an unrecognized event type", async () => {
            const provider = makeProvider();
            // Use a truly unrecognized type (not "payment" — that is now handled
            // by parseOneOffPaymentEvent for proration Preference webhooks).
            const body = { type: "checkout_preference_update", data: { id: "some-id" } };

            const event = await provider.parseWebhookEvent({}, body, makeDeps());

            expect(event.type).toBe("ignored");
            expect(event.providerEventId).toBe("some-id");
            // No SDK calls should be made for unknown types
            expect(mockPreApprovalGet).not.toHaveBeenCalled();
            expect(mockPaymentGet).not.toHaveBeenCalled();
        });

        it("returns ignored for 'test' event type", async () => {
            const provider = makeProvider();
            const body = { type: "test", data: { id: "" } };

            const event = await provider.parseWebhookEvent({}, body, makeDeps());
            expect(event.type).toBe("ignored");
        });

        it("'payment' event without :proration suffix in external_reference → ignored", async () => {
            // A `payment` webhook for a non-proration Preference should be ignored.
            // external_reference does NOT end in ":proration".
            const provider = makeProvider();

            mockPaymentGet.mockResolvedValueOnce({
                id: 99999,
                status: "approved",
                transaction_amount: 100,
                currency_id: "ARS",
                external_reference: `${SYSTEM_TENANT_ID}:some-sub-id`, // no :proration
            });

            const body = { type: "payment", data: { id: "pay-no-suffix" } };
            const event = await provider.parseWebhookEvent({}, body, makeDeps());

            expect(event.type).toBe("ignored");
            expect(mockPaymentGet).toHaveBeenCalledTimes(1);
        });
    });

    describe("MP API GET failure throws (not ignored)", () => {
        it("throws when PreApproval.get fails — causing non-2xx response so MP retries", async () => {
            const provider = makeProvider();

            mockPreApprovalGet.mockRejectedValueOnce(
                new Error("MP API unreachable")
            );

            const body = {
                type: "subscription_preapproval",
                data: { id: PREAPPROVAL_ID },
            };

            await expect(
                provider.parseWebhookEvent({}, body, makeDeps())
            ).rejects.toThrow(/failed to GET PreApproval/);
        });

        it("throws when the charge GET fails — causing non-2xx response so MP retries", async () => {
            const provider = makeProvider();

            mockChargeGet.mockRejectedValueOnce(
                new Error("API 503")
            );

            const body = {
                type: "subscription_authorized_payment",
                data: { id: "1111222233334444" },
            };

            await expect(
                provider.parseWebhookEvent({}, body, makeDeps())
            ).rejects.toThrow(/failed to GET authorized payment/);
        });

        it("does NOT return ignored when the MP API GET fails", async () => {
            const provider = makeProvider();

            mockPreApprovalGet.mockRejectedValueOnce(new Error("timeout"));

            const body = {
                type: "subscription_preapproval",
                data: { id: PREAPPROVAL_ID },
            };

            // Must throw, not return { type: "ignored" }
            let caughtEvent: unknown = null;
            try {
                caughtEvent = await provider.parseWebhookEvent({}, body, makeDeps());
            } catch {
                // expected
            }
            expect(caughtEvent).toBeNull();
        });
    });
});

// ---- M11 regression: the dedup key must distinguish real state changes ----

describe("MercadoPago providerEventId — state-aware dedup key", () => {
    beforeEach(() => vi.clearAllMocks());

    const preapprovalBody = { type: "subscription_preapproval", data: { id: PREAPPROVAL_ID } };
    const paymentBody = { type: "payment", data: { id: PAYMENT_ID_STR } };

    const preapproval = (status: string, last_modified: string) => ({
        id: PREAPPROVAL_ID,
        status,
        last_modified,
        external_reference: EXTERNAL_REFERENCE,
    });

    it("authorized → cancelled on the same PreApproval yields two distinct keys", async () => {
        const provider = makeProvider();
        mockPreApprovalGet
            .mockResolvedValueOnce(preapproval("authorized", "2026-01-01T00:00:00.000-03:00"))
            .mockResolvedValueOnce(preapproval("cancelled", "2026-02-01T00:00:00.000-03:00"));

        const first = await provider.parseWebhookEvent({}, preapprovalBody, makeDeps());
        const second = await provider.parseWebhookEvent({}, preapprovalBody, makeDeps());

        expect(first.type).toBe("subscription.activated");
        expect(second.type).toBe("subscription.cancelled");
        expect(second.providerEventId).not.toBe(first.providerEventId);
    });

    it("a redelivery of the same state yields the same key (replay still deduped)", async () => {
        const provider = makeProvider();
        const state = preapproval("authorized", "2026-01-01T00:00:00.000-03:00");
        mockPreApprovalGet.mockResolvedValueOnce(state).mockResolvedValueOnce(state);

        const first = await provider.parseWebhookEvent({}, preapprovalBody, makeDeps());
        const replay = await provider.parseWebhookEvent({}, preapprovalBody, makeDeps());

        expect(replay.providerEventId).toBe(first.providerEventId);
        expect(first.providerEventId).toBe(
            `${PREAPPROVAL_ID}:authorized:2026-01-01T00:00:00.000-03:00`
        );
    });

    it("approved → refunded on the same payment yields two distinct keys", async () => {
        const provider = makeProvider();
        mockPaymentGet
            .mockResolvedValueOnce({
                id: PAYMENT_ID_NUM,
                status: "approved",
                date_last_updated: "2026-01-01T00:00:00.000-03:00",
                transaction_amount: 100,
                currency_id: "ARS",
                external_reference: `${EXTERNAL_REFERENCE}:proration`,
            })
            .mockResolvedValueOnce({
                id: PAYMENT_ID_NUM,
                status: "refunded",
                date_last_updated: "2026-01-05T00:00:00.000-03:00",
                external_reference: `${EXTERNAL_REFERENCE}:proration`,
            });

        const approved = await provider.parseWebhookEvent({}, paymentBody, makeDeps());
        const refunded = await provider.parseWebhookEvent({}, paymentBody, makeDeps());

        expect(approved.type).toBe("subscription.payment_completed");
        expect(refunded.type).toBe("payment.refunded");
        expect(refunded.providerEventId).not.toBe(approved.providerEventId);
        // captureId stays the bare payment id (transaction lookup key)
        expect(refunded.captureId).toBe(PAYMENT_ID_STR);
    });
});
