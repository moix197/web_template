/**
 * Integration tests for the one-time payment checkout → capture flow.
 *
 * These tests exercise `processPaypalWebhookEvent` with real mongoose
 * models against an in-memory MongoDB. Only external calls (PayPal API,
 * email, broadcast) are mocked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { seedTwoIsolatedTenants } from "@moix197/test-utils/fixtures";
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

/**
 * Seed a tenant with a pending invoice in the real DB.
 * Returns the IDs needed to wire up the webhook fixture's custom_id.
 */
async function seedTenantWithInvoice(tenantIdOverride?: string) {
    const tenantId = tenantIdOverride
        ? new mongoose.Types.ObjectId(tenantIdOverride)
        : new mongoose.Types.ObjectId();
    const customerId = new mongoose.Types.ObjectId();
    const parentId = new mongoose.Types.ObjectId();
    const merchantAccountId = new mongoose.Types.ObjectId();

    const invoice = await InvoiceModel.create({
        tenantId,
        seqId: 1,
        kind: "one_time",
        parentModel: "Project",
        parent_id: parentId,
        payerCustomerId: customerId,
        billToName: "Test Customer",
        billToEmail: "customer@test.com",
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

    return { tenantId, customerId, parentId, invoice, checkoutSession };
}

/**
 * Build a PAYMENT.CAPTURE.COMPLETED event with the given custom_id.
 * Uses the real fixture as a base and patches the reference fields.
 */
function makeCaptureEvent(
    tenantId: string,
    invoiceId: string,
    overrides?: {
        captureId?: string;
        status?: string;
        amount?: string;
        currency?: string;
    },
): PayPalWebhookEvent {
    const base = loadPaypalFixture("payment-capture-completed") as PayPalWebhookEvent;
    return {
        ...base,
        resource: {
            ...base.resource,
            id: overrides?.captureId ?? base.resource.id,
            status: overrides?.status ?? base.resource.status,
            amount: {
                value: overrides?.amount ?? base.resource.amount?.value ?? "57.00",
                currency_code: overrides?.currency ?? base.resource.amount?.currency_code ?? "USD",
            },
            custom_id: `${tenantId}:${invoiceId}`,
        },
    };
}

function makeDeniedEvent(
    tenantId: string,
    invoiceId: string,
    captureId?: string,
): PayPalWebhookEvent {
    const base = loadPaypalFixture("payment-capture-denied") as PayPalWebhookEvent;
    return {
        ...base,
        resource: {
            ...base.resource,
            id: captureId ?? base.resource.id,
            custom_id: `${tenantId}:${invoiceId}`,
        },
    };
}

// ==================== Tests ====================

describe("Checkout → Capture flow (integration)", () => {
    describe("PAYMENT.CAPTURE.COMPLETED — happy path", () => {
        it("creates a transaction, marks invoice as paid, and approves checkout session", async () => {
            const { tenantId, invoice, checkoutSession } = await seedTenantWithInvoice();
            const event = makeCaptureEvent(
                tenantId.toString(),
                invoice._id.toString(),
            );

            const deps = makeDeps();
            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: tenantId.toString(), models: paymentModels },
                deps,
            );

            expect(result.status).toBe("processed");
            expect(result.invoiceStatus).toBe("paid");

            // Transaction was created in the DB
            const txns = await TransactionModel.find({ tenantId }).lean();
            expect(txns).toHaveLength(1);
            expect(txns[0]).toEqual(
                expect.objectContaining({
                    tenantId: tenantId,
                    status: "paid",
                    transactionId: event.resource.id,
                    provider: "paypal",
                    payerEmail: "customer@test.com",
                }),
            );

            // Invoice was updated to paid with transaction ref
            const updatedInvoice = await InvoiceModel.findById(invoice._id).lean();
            expect(updatedInvoice!.status).toBe("paid");
            expect(updatedInvoice!.transactions).toHaveLength(1);
            expect(updatedInvoice!.transactions[0]!.toString()).toBe(txns[0]!._id.toString());

            // CheckoutSession was approved
            const updatedSession = await CheckoutSessionModel.findById(checkoutSession._id).lean();
            expect(updatedSession!.status).toBe("approved");
        });
    });

    describe("PAYMENT.CAPTURE.DENIED — failure path", () => {
        it("creates a failed transaction and voids the invoice", async () => {
            const { tenantId, invoice } = await seedTenantWithInvoice();
            const event = makeDeniedEvent(
                tenantId.toString(),
                invoice._id.toString(),
            );

            const deps = makeDeps();
            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: tenantId.toString(), models: paymentModels },
                deps,
            );

            expect(result.status).toBe("processed");
            expect(result.invoiceStatus).toBe("void");

            // Transaction exists with failed status
            const txns = await TransactionModel.find({ tenantId }).lean();
            expect(txns).toHaveLength(1);
            expect(txns[0]!.status).toBe("failed");

            // Invoice is voided (no other paid/pending transactions exist)
            const updatedInvoice = await InvoiceModel.findById(invoice._id).lean();
            expect(updatedInvoice!.status).toBe("void");

            // CheckoutSession should NOT be approved (only happens on "paid")
            const sessions = await CheckoutSessionModel.find({ tenantId, status: "approved" }).lean();
            expect(sessions).toHaveLength(0);
        });
    });

    describe("Idempotency — duplicate capture webhook", () => {
        it("does not create a duplicate transaction on second webhook", async () => {
            const { tenantId, invoice } = await seedTenantWithInvoice();
            const captureId = "IDEMPOTENT-CAPTURE-001";
            const event = makeCaptureEvent(
                tenantId.toString(),
                invoice._id.toString(),
                { captureId },
            );

            const deps = makeDeps();

            // First call — creates the transaction
            await processPaypalWebhookEvent(
                { event, systemTenantId: tenantId.toString(), models: paymentModels },
                deps,
            );

            // Second call — should NOT create a duplicate
            await processPaypalWebhookEvent(
                { event, systemTenantId: tenantId.toString(), models: paymentModels },
                deps,
            );

            const txns = await TransactionModel.find({ tenantId, transactionId: captureId }).lean();
            expect(txns).toHaveLength(1);

            // Invoice should still have exactly one transaction ref
            const updatedInvoice = await InvoiceModel.findById(invoice._id).lean();
            expect(updatedInvoice!.transactions).toHaveLength(1);
        });
    });

    describe("Tenant isolation", () => {
        it("capture for Tenant A does not create records in Tenant B", async () => {
            // Seed two isolated tenants with invoices
            const tenantAId = new mongoose.Types.ObjectId();
            const tenantBId = new mongoose.Types.ObjectId();

            const seedA = await seedTenantWithInvoice(tenantAId.toString());
            const seedB = await seedTenantWithInvoice(tenantBId.toString());

            // Process capture ONLY for Tenant A
            const event = makeCaptureEvent(
                tenantAId.toString(),
                seedA.invoice._id.toString(),
            );

            const deps = makeDeps();
            await processPaypalWebhookEvent(
                { event, systemTenantId: tenantAId.toString(), models: paymentModels },
                deps,
            );

            // Tenant A has a transaction
            const txnsA = await TransactionModel.find({ tenantId: tenantAId }).lean();
            expect(txnsA).toHaveLength(1);

            // Tenant B has NO transactions — critical isolation check
            const txnsB = await TransactionModel.find({ tenantId: tenantBId }).lean();
            expect(txnsB).toHaveLength(0);

            // Tenant B's invoice is still pending
            const invoiceB = await InvoiceModel.findById(seedB.invoice._id).lean();
            expect(invoiceB!.status).toBe("pending");

            // Tenant B's checkout session is still pending
            const sessionB = await CheckoutSessionModel.findById(seedB.checkoutSession._id).lean();
            expect(sessionB!.status).toBe("pending");
        });
    });
});
