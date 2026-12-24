/**
 * Integration tests for edge cases and safety nets on the PayPal webhook
 * handler. Covers the "gracefully fail / stay consistent" paths that only
 * manifest when a real DB is involved.
 *
 * Phase 7 extensions: PayPal PAYMENT.CAPTURE.REFUNDED routing confirmation;
 * MP payment.refunded on one-time invoice; MP payment.refunded on subscription invoice.
 */
import { describe, it, expect, vi } from "vitest";
import mongoose from "mongoose";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { loadPaypalFixture } from "@moix197/payments/testing";
import {
    processPaypalWebhookEvent,
    type PayPalWebhookEvent,
    type PaypalWebhookHandlerDeps,
} from "../../helpers/paypalWebhookHandler";
import { dispatchWebhookEvent } from "../../helpers/webhookDispatcher";
import type { CanonicalPaymentEvent } from "../../interface";
import { useIntegrationDb } from "./setup";
import {
    paymentModels,
    InvoiceModel,
    TransactionModel,
    CheckoutSessionModel,
    SubscriptionModel,
    PlanModel,
    TenantModel,
} from "./models";
import type { PaymentStatus } from "@moix197/helpers";

useIntegrationDb();

// ==================== Helpers ====================

function mapPaymentStatus(paypalStatus: string): PaymentStatus {
    switch (paypalStatus.toUpperCase()) {
        case "COMPLETED":
        case "APPROVED":
            return "paid";
        case "DENIED":
        case "DECLINED":
        case "FAILED":
            return "failed";
        case "REFUNDED":
            return "refunded";
        case "VOIDED":
            return "void";
        default:
            return "pending";
    }
}

function makeDeps(overrides?: Partial<PaypalWebhookHandlerDeps>): PaypalWebhookHandlerDeps {
    return {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast: vi.fn(),
        mapPaymentStatus,
        ...overrides,
    };
}

async function seedPendingInvoice(tenantIdOverride?: mongoose.Types.ObjectId) {
    const tenantId = tenantIdOverride ?? new mongoose.Types.ObjectId();
    const customerId = new mongoose.Types.ObjectId();
    const parentId = new mongoose.Types.ObjectId();
    const merchantAccountId = new mongoose.Types.ObjectId();

    const invoice = await InvoiceModel.create({
        tenantId,
        kind: "one_time",
        parentModel: "Project",
        parent_id: parentId,
        payerCustomerId: customerId,
        billToName: "Edge Customer",
        billToEmail: "edge@test.com",
        provider: "paypal",
        amountDue: 57.0,
        currency: "USD",
        status: "pending",
        transactions: [],
    });

    const checkoutSession = await CheckoutSessionModel.create({
        tenantId,
        kind: "one_time",
        targetModel: "Invoice",
        targetId: invoice._id,
        provider: "paypal",
        merchantAccountId,
        amount: 57.0,
        currency: "USD",
        status: "pending",
        billToModel: "Customer",
        billToId: customerId,
    });

    return { tenantId, invoice, checkoutSession };
}

function makeCaptureEvent(
    customId: string,
    overrides?: { captureId?: string },
): PayPalWebhookEvent {
    const base = loadPaypalFixture("payment-capture-completed") as PayPalWebhookEvent;
    return {
        ...base,
        resource: {
            ...base.resource,
            id: overrides?.captureId ?? base.resource.id,
            amount: {
                value: base.resource.amount?.value ?? "57.00",
                currency_code: base.resource.amount?.currency_code ?? "USD",
            },
            custom_id: customId,
        },
    };
}

// ==================== Tests ====================

describe("Edge cases and safety nets (integration)", () => {
    describe("Malformed / missing references", () => {
        it("returns error and writes nothing when custom_id is malformed", async () => {
            const event = makeCaptureEvent("not-a-valid-reference");

            const result = await processPaypalWebhookEvent(
                {
                    event,
                    systemTenantId: new mongoose.Types.ObjectId().toString(),
                    models: paymentModels,
                },
                makeDeps(),
            );

            expect(result.status).toBe("error");
            expect(result.message).toContain("Invalid custom_id");

            // No orphan writes
            expect(await TransactionModel.countDocuments()).toBe(0);
            expect(await InvoiceModel.countDocuments()).toBe(0);
        });

        it("returns error when the invoice does not exist for the given tenant+id", async () => {
            const tenantId = new mongoose.Types.ObjectId();
            const phantomInvoiceId = new mongoose.Types.ObjectId();
            const event = makeCaptureEvent(
                `${tenantId.toString()}:${phantomInvoiceId.toString()}`,
            );

            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            expect(result.status).toBe("error");
            expect(result.message).toBe("Invoice not found");

            // No orphan transaction created when the invoice is missing
            expect(await TransactionModel.countDocuments()).toBe(0);
        });

        it("returns error when invoice exists but belongs to a different tenant (cross-tenant guard)", async () => {
            // Seed invoice for Tenant A, send a webhook scoped to Tenant B
            // pointing at Tenant A's invoice ID. The handler's query filters
            // on `{_id, tenantId}`, so it must not find the invoice.
            const seedA = await seedPendingInvoice();
            const tenantB = new mongoose.Types.ObjectId();

            const event = makeCaptureEvent(
                `${tenantB.toString()}:${seedA.invoice._id.toString()}`,
            );

            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: tenantB.toString(), models: paymentModels },
                makeDeps(),
            );

            expect(result.status).toBe("error");
            expect(result.message).toBe("Invoice not found");

            // Tenant A's invoice is still pending — no spillover write
            const invoiceA = await InvoiceModel.findById(seedA.invoice._id).lean();
            expect(invoiceA!.status).toBe("pending");

            // No transactions created under either tenant
            expect(await TransactionModel.countDocuments()).toBe(0);
        });
    });

    describe("Idempotency under concurrency", () => {
        it("two concurrent identical captures result in exactly one transaction", async () => {
            // The Transaction model has a unique compound index on
            // { tenantId, transactionId } (see models.ts). Under concurrency,
            // both handler calls can read "no existing transaction" and try
            // to insert — the index must reject one of them, leaving the DB
            // with exactly one row.
            // Precondition: the index must already exist (setup waits for the
            // background index builds; without that the race inserts two rows).
            const indexes = await TransactionModel.collection.indexes();
            expect(indexes).toContainEqual(
                expect.objectContaining({ key: { tenantId: 1, transactionId: 1 }, unique: true }),
            );
            const seed = await seedPendingInvoice();
            const captureId = "CONCURRENT-CAPTURE-001";
            const event = makeCaptureEvent(
                `${seed.tenantId.toString()}:${seed.invoice._id.toString()}`,
                { captureId },
            );

            const deps = makeDeps();
            const results = await Promise.allSettled([
                processPaypalWebhookEvent(
                    { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                    deps,
                ),
                processPaypalWebhookEvent(
                    { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                    deps,
                ),
            ]);

            // At least one must succeed; the other is allowed to throw on
            // the unique index or return — either way the DB is the thing
            // we assert against.
            const fulfilled = results.filter((r) => r.status === "fulfilled");
            expect(fulfilled.length).toBeGreaterThanOrEqual(1);

            const txns = await TransactionModel.find({
                tenantId: seed.tenantId,
                transactionId: captureId,
            }).lean();
            expect(txns).toHaveLength(1);

            // Invoice has exactly one transaction reference (no duplicates
            // from the read-check-write in `processPaymentWebhook`).
            const invoice = await InvoiceModel.findById(seed.invoice._id).lean();
            expect(invoice!.transactions).toHaveLength(1);
            expect(invoice!.status).toBe("paid");
        });
    });
});

// ==================== Phase 7: Refund Routing ====================

const REFUND_SYSTEM_TENANT_ID_OBJ = new mongoose.Types.ObjectId();
const REFUND_SYSTEM_TENANT_ID = REFUND_SYSTEM_TENANT_ID_OBJ.toString();

function makeRefundDispatchDeps() {
    return {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast: vi.fn(),
        models: paymentModels,
    };
}

/**
 * Seed a paid transaction + invoice for a one-time payment, returning
 * the transaction, invoice, and the captureId stored on the transaction.
 *
 * The transaction's `transactionId` field is what the dispatcher uses
 * to look up the record from a `payment.refunded` event's `captureId`.
 */
async function seedPaidTransactionAndInvoice(opts: {
    captureId: string;
    subscriptionId?: mongoose.Types.ObjectId;
}) {
    const { captureId, subscriptionId } = opts;
    const tenantId = REFUND_SYSTEM_TENANT_ID_OBJ;
    const customerId = new mongoose.Types.ObjectId();
    const parentId = new mongoose.Types.ObjectId();
    const merchantAccountId = new mongoose.Types.ObjectId();

    const invoice = await InvoiceModel.create({
        tenantId,
        kind: subscriptionId ? "recurring" : "one_time",
        parentModel: subscriptionId ? "Subscription" : "Project",
        parent_id: subscriptionId ?? parentId,
        payerCustomerId: customerId,
        billToName: "Refund Test Customer",
        billToEmail: "refund@test.com",
        provider: "mercadopago",
        amountDue: 1500.0,
        currency: "ARS",
        status: "paid",
        transactions: [],
        ...(subscriptionId ? { subscriptionId } : {}),
        ...(subscriptionId ? { periodStart: new Date() } : {}),
    });

    const transaction = await TransactionModel.create({
        tenantId,
        status: "paid",
        transactionId: captureId,
        amount: 1500.0,
        currency: "ARS",
        invoiceId: invoice._id,
        provider: "mercadopago",
        payerCustomerId: customerId,
        payerEmail: "refund@test.com",
    });

    // Link transaction to invoice
    await InvoiceModel.findByIdAndUpdate(invoice._id, {
        $push: { transactions: transaction._id },
    });

    return { invoice, transaction, tenantId, customerId, parentId, merchantAccountId };
}

describe("Phase 7: PayPal PAYMENT.CAPTURE.REFUNDED routing (integration)", () => {
    it("PayPal refund event marks transaction and invoice refunded", async () => {
        // Seed a paid transaction with captureId matching the PayPal refund fixture
        // The fixture's capture_id is "5LK72275CG489890D"
        const PAYPAL_CAPTURE_ID = "5LK72275CG489890D";
        const tenantId = new mongoose.Types.ObjectId();
        const customerId = new mongoose.Types.ObjectId();
        const parentId = new mongoose.Types.ObjectId();

        const invoice = await InvoiceModel.create({
            tenantId,
            kind: "one_time",
            parentModel: "Project",
            parent_id: parentId,
            payerCustomerId: customerId,
            billToName: "PayPal Refund Customer",
            billToEmail: "pprefund@test.com",
            provider: "paypal",
            amountDue: 0.15,
            currency: "USD",
            status: "paid",
            transactions: [],
        });

        const transaction = await TransactionModel.create({
            tenantId,
            status: "paid",
            transactionId: PAYPAL_CAPTURE_ID,
            amount: 0.15,
            currency: "USD",
            invoiceId: invoice._id,
            provider: "paypal",
            payerCustomerId: customerId,
            payerEmail: "pprefund@test.com",
        });

        // Load the PayPal PAYMENT.CAPTURE.REFUNDED fixture and dispatch it
        const baseFixture = loadPaypalFixture("payment-capture-refunded") as PayPalWebhookEvent;
        const refundEvent: PayPalWebhookEvent = {
            ...baseFixture,
            resource: {
                ...baseFixture.resource,
                capture_id: PAYPAL_CAPTURE_ID,
            },
        };

        function mapStatus(paypalStatus: string): PaymentStatus {
            if (paypalStatus.toUpperCase() === "COMPLETED") return "paid";
            if (paypalStatus.toUpperCase() === "REFUNDED") return "refunded";
            return "pending";
        }

        const result = await processPaypalWebhookEvent(
            { event: refundEvent, systemTenantId: tenantId.toString(), models: paymentModels },
            {
                getDataFromDb,
                addItemToDb,
                updateItemFromDb,
                secureBroadcast: vi.fn(),
                mapPaymentStatus: mapStatus,
            }
        );

        expect(result.status).toBe("processed");
        expect(result.invoiceStatus).toBe("refunded");

        // Transaction must be refunded
        const updatedTxn = await TransactionModel.findById(transaction._id).lean();
        expect(updatedTxn!.status).toBe("refunded");

        // Invoice must be refunded
        const updatedInvoice = await InvoiceModel.findById(invoice._id).lean();
        expect(updatedInvoice!.status).toBe("refunded");
    });
});

describe("Phase 7: MP payment.refunded routing (integration)", () => {
    it("MP payment.refunded on a one-time invoice (no subscriptionId) marks invoice + transaction refunded", async () => {
        // A standalone one-time payment that was refunded by MercadoPago.
        // The canonical event has captureId = original payment id.
        // The dispatcher must resolve the transaction by captureId, then find
        // the invoice from transaction.invoiceId — NOT from a subscriptionId lookup.
        const MP_CAPTURE_ID = "mp-onetime-refund-001";
        const { invoice, transaction } = await seedPaidTransactionAndInvoice({
            captureId: MP_CAPTURE_ID,
            // No subscriptionId — this is a one-time invoice
        });

        const refundEvent: CanonicalPaymentEvent = {
            type: "payment.refunded",
            tenantId: REFUND_SYSTEM_TENANT_ID,
            providerEventId: MP_CAPTURE_ID,
            captureId: MP_CAPTURE_ID,
            raw: {},
        };

        const result = await dispatchWebhookEvent(refundEvent, makeRefundDispatchDeps(), "mercadopago");
        expect(result.status).toBe("processed");
        expect(result.message).toBe("Refund processed");
        expect(result.invoiceStatus).toBe("refunded");

        // Transaction must be refunded
        const updatedTxn = await TransactionModel.findById(transaction._id).lean();
        expect(updatedTxn!.status).toBe("refunded");

        // Invoice must be refunded
        const updatedInvoice = await InvoiceModel.findById(invoice._id).lean();
        expect(updatedInvoice!.status).toBe("refunded");
    });

    it("MP payment.refunded on a subscription invoice marks invoice + transaction refunded", async () => {
        // A recurring subscription charge that was refunded.
        // The dispatcher resolves invoice via transaction.invoiceId regardless of
        // whether the invoice has a subscriptionId — no subscription-specific
        // lookup is needed.
        const MP_SUB_CAPTURE_ID = "mp-sub-refund-001";

        // Create a minimal subscription so we can reference it in the invoice
        const tenantId = REFUND_SYSTEM_TENANT_ID_OBJ;
        const userTenantId = new mongoose.Types.ObjectId();

        // Ensure tenant exists for subscription seeding
        if (!(await TenantModel.findById(tenantId).lean())) {
            await TenantModel.create({
                _id: tenantId,
                name: "Refund Tenant",
                slug: `refund-tenant-${tenantId.toString().slice(-8)}`,
                industry: "system",
                plan: "platform",
                status: "active",
            });
        }

        const plan = await PlanModel.create({
            tenantId,
            seqId: Math.floor(Math.random() * 100000),
            code: `mp-refund-plan-${Date.now()}`,
            name: "MP Refund Plan",
            price: 1500.0,
            currency: "ARS",
            interval: "month",
            intervalCount: 1,
            status: "active",
            ownerType: "tenant",
            targetType: "tenant",
            meta: {},
        });

        const subscription = await SubscriptionModel.create({
            tenantId,
            parentModel: "Tenant",
            ownerType: "tenant",
            parent_id: userTenantId,
            planId: plan._id,
            planName: plan.name,
            price: plan.price,
            currency: "ARS",
            interval: "month",
            intervalCount: 1,
            billingAccountCustomerId: userTenantId,
            billToDisplay: { name: "Refund Sub User", email: "refsub@test.com" },
            status: "active",
            meta: {},
        });

        const { invoice, transaction } = await seedPaidTransactionAndInvoice({
            captureId: MP_SUB_CAPTURE_ID,
            subscriptionId: subscription._id as mongoose.Types.ObjectId,
        });

        const refundEvent: CanonicalPaymentEvent = {
            type: "payment.refunded",
            tenantId: REFUND_SYSTEM_TENANT_ID,
            providerEventId: MP_SUB_CAPTURE_ID,
            captureId: MP_SUB_CAPTURE_ID,
            raw: {},
        };

        const result = await dispatchWebhookEvent(refundEvent, makeRefundDispatchDeps(), "mercadopago");
        expect(result.status).toBe("processed");
        expect(result.message).toBe("Refund processed");
        expect(result.invoiceStatus).toBe("refunded");

        // Transaction must be refunded
        const updatedTxn = await TransactionModel.findById(transaction._id).lean();
        expect(updatedTxn!.status).toBe("refunded");

        // Invoice must be refunded (even though it has a subscriptionId)
        const updatedInvoice = await InvoiceModel.findById(invoice._id).lean();
        expect(updatedInvoice!.status).toBe("refunded");
    });

    it("MP payment.refunded is idempotent — second dispatch returns already_processed", async () => {
        const MP_IDEM_CAPTURE_ID = "mp-refund-idempotent-001";
        await seedPaidTransactionAndInvoice({ captureId: MP_IDEM_CAPTURE_ID });

        const refundEvent: CanonicalPaymentEvent = {
            type: "payment.refunded",
            tenantId: REFUND_SYSTEM_TENANT_ID,
            providerEventId: MP_IDEM_CAPTURE_ID,
            captureId: MP_IDEM_CAPTURE_ID,
            raw: {},
        };

        const deps = makeRefundDispatchDeps();
        const first = await dispatchWebhookEvent(refundEvent, deps, "mercadopago");
        expect(first.status).toBe("processed");

        // Second dispatch with same providerEventId → dedup
        const second = await dispatchWebhookEvent(refundEvent, deps, "mercadopago");
        expect(second.status).toBe("already_processed");

        // Only one transaction in refunded state
        const txns = await TransactionModel.find({
            tenantId: REFUND_SYSTEM_TENANT_ID_OBJ,
            transactionId: MP_IDEM_CAPTURE_ID,
        }).lean();
        expect(txns).toHaveLength(1);
        expect(txns[0]!.status).toBe("refunded");
    });
});
