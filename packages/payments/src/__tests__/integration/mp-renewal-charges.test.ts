/**
 * MercadoPago renewal charges, end to end: the documented notification, the
 * documented API answers, the real SDK (only `fetch` is replaced, so the URLs
 * are the ones the SDK really calls) and the real DB layer.
 *
 * Shapes from the public documentation:
 * - Notified events: /developers/en/docs/subscriptions/subscription-notifications
 *   (`subscription_authorized_payment` → GET /authorized_payments/{id};
 *   `payment` → GET /v1/payments/{id}).
 * - Charge: /developers/en/reference/online-payments/subscriptions/get-authorized-payment/get
 * - Payment: /developers/en/reference/online-payments/subscriptions/get-payment/get
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import mongoose from "mongoose";
import type { SubscriptionStatus } from "@moix197/helpers";
import { getDataFromDb, addItemToDb, updateItemFromDb, deleteItemFromDb } from "@moix197/db/server";
import { MercadoPagoProvider } from "../../providers/mercadopago";
import { dispatchWebhookEvent } from "../../helpers/webhookDispatcher";
import { useIntegrationDb } from "./setup";
import { paymentModels, TenantModel, PlanModel, SubscriptionModel, InvoiceModel, TransactionModel } from "./models";

useIntegrationDb();

const SYSTEM_TENANT_ID = new mongoose.Types.ObjectId();
const PREAPPROVAL_ID = "2c938084726fca480172750000000000";
const CHARGE_ID = "6114264375";
const PAYMENT_ID = 19951521071;
const DAY_MS = 24 * 60 * 60 * 1000;

// ==================== Documented messages ====================

const chargeNotification = (id: string = CHARGE_ID) => ({
    id: 12345,
    live_mode: true,
    type: "subscription_authorized_payment",
    date_created: "2026-12-01T10:04:58.396-04:00",
    user_id: 44444,
    api_version: "v1",
    action: "updated",
    data: { id },
});

const paymentNotification = (id: string = String(PAYMENT_ID)) => ({
    ...chargeNotification(id),
    type: "payment",
    action: "payment.updated",
});

type Json = Record<string, unknown>;

/** The page's example answer of GET /authorized_payments/{id}, amounts as strings included. */
function charge(reference: string, overrides: Json = {}): Json {
    return {
        id: Number(CHARGE_ID),
        type: "scheduled",
        date_created: "2026-12-01T11:12:25.892-04:00",
        last_modified: "2026-12-01T11:12:25.892-04:00",
        preapproval_id: PREAPPROVAL_ID,
        reason: "Pro plan",
        external_reference: reference,
        currency_id: "ARS",
        transaction_amount: "1500.00",
        debit_date: "2026-12-01T11:12:25.892-04:00",
        retry_attempt: 1,
        status: "processed",
        summarized: "done",
        payment: { id: PAYMENT_ID, status: "approved", status_detail: "accredited" },
        ...overrides,
    };
}

const REJECTED = {
    status: "recycling",
    summarized: "pending",
    payment: { id: PAYMENT_ID, status: "rejected", status_detail: "cc_rejected_insufficient_amount" },
};

function payment(reference: string, overrides: Json = {}): Json {
    return {
        id: PAYMENT_ID,
        date_last_updated: "2026-12-02T11:26:38.000Z",
        operation_type: "recurring_payment",
        status: "approved",
        status_detail: "accredited",
        currency_id: "ARS",
        external_reference: reference,
        transaction_amount: 1500,
        transaction_amount_refunded: 0,
        ...overrides,
    };
}

// ==================== The API behind the SDK ====================

const api = new Map<string, Json>();
const requested: string[] = [];

beforeEach(() => {
    api.clear();
    requested.length = 0;
    vi.stubGlobal("fetch", async (url: string) => {
        const { pathname } = new URL(url);
        requested.push(pathname);
        const body = api.get(pathname);
        return new Response(JSON.stringify(body ?? { message: "not found", status: 404 }), { status: body ? 200 : 404 });
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const chargeIs = (body: Json, id: string = CHARGE_ID) => api.set(`/authorized_payments/${id}`, body);
const paymentIs = (body: Json, id: string = String(PAYMENT_ID)) => api.set(`/v1/payments/${id}`, body);

async function deliver(body: unknown) {
    const provider = new MercadoPagoProvider({ mp_access_token: "t", mp_webhook_secret: "s" }, String(SYSTEM_TENANT_ID), "sandbox");
    const deps = { getDataFromDb, models: paymentModels };
    const event = await provider.parseWebhookEvent({}, body, { ...deps, systemTenantId: String(SYSTEM_TENANT_ID) });
    return dispatchWebhookEvent(event, { ...deps, addItemToDb, updateItemFromDb, deleteItemFromDb, secureBroadcast: vi.fn() }, "mercadopago");
}

// ==================== Fixtures ====================

async function seedSubscription(status: SubscriptionStatus = "active", periodEnd: Date = new Date(Date.now() - 60_000)) {
    await TenantModel.create({ _id: SYSTEM_TENANT_ID, name: "System", slug: "system-mp", industry: "system", plan: "platform", status: "active" });
    const tenant = await TenantModel.create({ name: "Workshop", slug: "workshop-mp", industry: "workshop", plan: "pro", status: "active" });
    const plan = await PlanModel.create({
        tenantId: SYSTEM_TENANT_ID, seqId: 1, code: "mp-renewal", name: "Pro plan", price: 1500, currency: "ARS",
        interval: "month", intervalCount: 1, status: "active", ownerType: "tenant", targetType: "tenant", meta: {},
    });
    const subscription = await SubscriptionModel.create({
        tenantId: SYSTEM_TENANT_ID, parentModel: "Tenant", ownerType: "tenant", parent_id: tenant._id,
        planId: plan._id, planName: plan.name, price: 1500, currency: "ARS", interval: "month", intervalCount: 1,
        billingAccountCustomerId: tenant._id, billToDisplay: { name: "Payer", email: "payer@example.com" },
        providerSubscription: { provider: "mercadopago", id: PREAPPROVAL_ID, merchantAccountId: null },
        status, meta: {},
        currentPeriodStart: new Date(periodEnd.getTime() - 30 * DAY_MS), currentPeriodEnd: periodEnd,
    });
    return { id: subscription._id, reference: `${SYSTEM_TENANT_ID}:${subscription._id}`, oldEnd: periodEnd };
}

const readSubscription = async (id: mongoose.Types.ObjectId) => {
    const row = await SubscriptionModel.findById(id).lean();
    if (!row) throw new Error("subscription is gone");
    return row;
};

// ==================== Tests ====================

describe("MercadoPago renewal charge", () => {
    it("a paid renewal is read from the charge, recorded once and extends the period", async () => {
        const { id, reference, oldEnd } = await seedSubscription();
        chargeIs(charge(reference));

        const result = await deliver(chargeNotification());

        expect(requested).toEqual([`/authorized_payments/${CHARGE_ID}`]);
        expect(result.status).toBe("processed");
        // Under the PAYMENT id: refunds name the payment, not the charge.
        expect(await TransactionModel.find().lean()).toEqual([
            expect.objectContaining({ transactionId: String(PAYMENT_ID), amount: 1500, currency: "ARS", status: "paid", provider: "mercadopago" }),
        ]);
        expect(await InvoiceModel.find().lean()).toEqual([expect.objectContaining({ status: "paid", amountDue: 1500 })]);
        const after = await readSubscription(id);
        expect(new Date(String(after.currentPeriodEnd)).getTime()).toBeGreaterThan(oldEnd.getTime() + 27 * DAY_MS);
    });

    it("repeats, and later notifications of the same paid charge, record nothing more", async () => {
        const { reference } = await seedSubscription();
        chargeIs(charge(reference));
        paymentIs(payment(reference));
        await deliver(chargeNotification());

        expect((await deliver(chargeNotification())).status).toBe("already_processed");
        chargeIs(charge(reference, { last_modified: "2026-12-01T12:00:00.000-04:00" }));
        expect((await deliver(chargeNotification())).status).toBe("already_processed");
        // The `payment` topic announces the same money.
        expect((await deliver(paymentNotification())).status).toBe("ignored");

        expect(await TransactionModel.countDocuments()).toBe(1);
        expect(await InvoiceModel.countDocuments()).toBe(1);
    });

    it("two notifications of one paid charge at the same instant record it once", async () => {
        const { reference } = await seedSubscription();
        chargeIs(charge(reference));

        const results = await Promise.allSettled([deliver(chargeNotification()), deliver(chargeNotification())]);

        expect(results.some((r) => r.status === "fulfilled" && r.value.status === "processed")).toBe(true);
        expect(await TransactionModel.countDocuments()).toBe(1);
        expect(await InvoiceModel.countDocuments()).toBe(1);
    });

    it("a charge that is only scheduled, or still in process, records nothing and does not hide the payment", async () => {
        const { id, reference } = await seedSubscription();
        chargeIs(charge(reference, { status: "scheduled", summarized: "pending", payment: undefined }));
        expect((await deliver(chargeNotification())).status).toBe("ignored");
        chargeIs(charge(reference, { status: "recycling", payment: { id: PAYMENT_ID, status: "in_process", status_detail: "pending_contingency" } }));
        expect((await deliver(chargeNotification())).status).toBe("ignored");
        expect((await readSubscription(id)).status).toBe("active");

        chargeIs(charge(reference));
        expect((await deliver(chargeNotification())).status).toBe("processed");
        expect(await TransactionModel.countDocuments()).toBe(1);
    });

    it("a rejected renewal suspends, and the paid retry of the same charge brings the plan back", async () => {
        const { id, reference } = await seedSubscription();
        chargeIs(charge(reference, REJECTED));
        expect((await deliver(chargeNotification())).status).toBe("processed");
        expect((await readSubscription(id)).status).toBe("suspended");
        expect(await TransactionModel.countDocuments()).toBe(0);

        chargeIs(charge(reference, {
            last_modified: "2026-12-03T11:12:25.892-04:00",
            retry_attempt: 2,
            payment: { id: PAYMENT_ID + 1, status: "approved", status_detail: "accredited" },
        }));
        expect((await deliver(chargeNotification())).status).toBe("processed");
        expect((await readSubscription(id)).status).toBe("active");
        expect(await TransactionModel.find().lean()).toEqual([expect.objectContaining({ transactionId: String(PAYMENT_ID + 1), status: "paid" })]);
    });

    it("a rejection delivered after the payment reads the charge as paid and suspends nothing", async () => {
        const { id, reference } = await seedSubscription();
        chargeIs(charge(reference));
        await deliver(chargeNotification());
        // The notification was sent for the rejection; the API answers with today's state.
        await deliver({ ...chargeNotification(), id: 12346, date_created: "2026-11-30T10:00:00.000-04:00" });
        expect((await readSubscription(id)).status).toBe("active");
        expect(await TransactionModel.countDocuments()).toBe(1);
    });

    it("an older charge that failed for good does not suspend a plan paid by a later charge", async () => {
        const { id, reference } = await seedSubscription();
        chargeIs(charge(reference));
        await deliver(chargeNotification());
        chargeIs(charge(reference, {
            ...REJECTED, id: 6114264000, status: "processed", last_modified: "2026-11-01T11:12:25.892-04:00",
            payment: { id: 111, status: "rejected", status_detail: "cc_rejected_other_reason" },
        }), "6114264000");
        await deliver(chargeNotification("6114264000"));
        expect((await readSubscription(id)).status).toBe("active");
    });

    it("without our reference the charge is linked by its subscription id", async () => {
        const { id } = await seedSubscription();
        chargeIs(charge("", { external_reference: 23546246234 }));
        expect((await deliver(chargeNotification())).status).toBe("processed");
        expect(await InvoiceModel.find().lean()).toEqual([expect.objectContaining({ subscriptionId: id, status: "paid" })]);
    });

    it.each(["payment", "charge"])("a full refund announced by the %s topic refunds the renewal and suspends the plan", async (topic) => {
        const { id, reference } = await seedSubscription();
        chargeIs(charge(reference));
        await deliver(chargeNotification());

        chargeIs(charge(reference, { payment: { id: PAYMENT_ID, status: "refunded", status_detail: "refunded" } }));
        paymentIs(payment(reference, { status: "refunded", status_detail: "refunded", transaction_amount_refunded: 1500 }));
        const body = topic === "payment" ? paymentNotification() : chargeNotification();
        expect((await deliver(body)).status).toBe("processed");
        expect((await deliver(body)).status).toBe("already_processed");

        expect(await TransactionModel.find().lean()).toEqual([expect.objectContaining({ status: "refunded" })]);
        expect(await InvoiceModel.find().lean()).toEqual([expect.objectContaining({ status: "refunded" })]);
        expect((await readSubscription(id)).status).toBe("suspended");
    });

    it("a partial refund (payment stays approved) is recorded and the plan stays", async () => {
        const { id, reference } = await seedSubscription();
        chargeIs(charge(reference));
        await deliver(chargeNotification());

        paymentIs(payment(reference, { status_detail: "partially_refunded", transaction_amount_refunded: 25 }));
        expect((await deliver(paymentNotification())).status).toBe("processed");

        expect(await TransactionModel.find().lean()).toEqual([
            expect.objectContaining({ status: "paid", meta: expect.objectContaining({ refundedTotal: 25 }) }),
        ]);
        expect((await readSubscription(id)).status).toBe("active");
    });

    it("a refund that arrives before its charge asks for a retry, and the retry works once the charge is in", async () => {
        const { reference } = await seedSubscription();
        const now = new Date().toISOString();
        paymentIs(payment(reference, { status_detail: "partially_refunded", transaction_amount_refunded: 25, date_last_updated: now }));
        await expect(deliver(paymentNotification())).rejects.toThrow("Transaction not found for refund");

        chargeIs(charge(reference, { payment: { id: PAYMENT_ID, status: "approved", status_detail: "partially_refunded" } }));
        expect((await deliver(chargeNotification())).status).toBe("processed");
        expect((await deliver(paymentNotification())).status).toBe("processed");
        expect(await TransactionModel.find().lean()).toEqual([
            expect.objectContaining({ amount: 1500, meta: expect.objectContaining({ refundedTotal: 25 }) }),
        ]);
    });
});
