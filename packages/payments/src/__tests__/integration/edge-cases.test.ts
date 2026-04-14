/**
 * Integration tests for edge cases and safety nets on the PayPal webhook
 * handler. Covers the "gracefully fail / stay consistent" paths that only
 * manifest when a real DB is involved.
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
import { useIntegrationDb } from "./setup";
import {
    paymentModels,
    InvoiceModel,
    TransactionModel,
    CheckoutSessionModel,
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
