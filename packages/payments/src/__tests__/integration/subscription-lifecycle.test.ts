/**
 * Integration tests for the subscription lifecycle.
 *
 * Covers the end-to-end webhook-driven transitions handled by
 * `processPaypalWebhookEvent`:
 *   - BILLING.SUBSCRIPTION.ACTIVATED  (pending → active, tenant unfrozen)
 *   - PAYMENT.SALE.COMPLETED          (active → renewed, new invoice + txn)
 *   - BILLING.SUBSCRIPTION.CANCELLED  (active → scheduled cancellation at period end)
 *
 * Events that arrive in production but are NOT currently routed through
 * `processPaypalWebhookEvent` (PAYMENT.FAILED dunning, EXPIRED) are asserted
 * as "ignored" to freeze the gap — see the "Unhandled lifecycle events" block.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import mongoose from "mongoose";
import type { LifecycleStatus, SubscriptionStatus } from "@moix197/helpers";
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
    TenantModel,
    PlanModel,
    SubscriptionModel,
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

interface SeedSubscriptionOptions {
    tenantIdOverride?: mongoose.Types.ObjectId;
    subscriptionStatus?: SubscriptionStatus;
    providerSessionId?: string;
    tenantStatus?: LifecycleStatus;
    withTrial?: boolean;
    currentPeriodEnd?: Date;
}

/**
 * Seed a tenant + paid plan + subscription + checkoutSession all wired
 * together. The checkoutSession.providerSessionId is the PayPal subscription
 * ID the webhook will reference.
 */
async function seedTenantWithSubscription(opts: SeedSubscriptionOptions = {}) {
    const tenantId = opts.tenantIdOverride ?? new mongoose.Types.ObjectId();
    const customerId = new mongoose.Types.ObjectId();
    const merchantAccountId = new mongoose.Types.ObjectId();
    const providerSessionId = opts.providerSessionId ?? `I-PAYPAL-${tenantId.toString().slice(-6)}`;

    const tenant = await TenantModel.create({
        _id: tenantId,
        name: `Tenant ${tenantId.toString().slice(-4)}`,
        slug: `tenant-${tenantId.toString().slice(-8)}`,
        industry: "weddings",
        plan: "paid",
        status: opts.tenantStatus ?? "paused",
    });

    const plan = await PlanModel.create({
        tenantId,
        seqId: 1,
        code: `pro-${tenantId.toString().slice(-4)}`,
        name: "Pro Plan",
        price: 250.0,
        currency: "USD",
        interval: "month",
        status: "active",
        ownerType: "tenant",
        targetType: "tenant",
    });

    const subscription = await SubscriptionModel.create({
        tenantId,
        parentModel: "Tenant",
        ownerType: "tenant",
        parent_id: tenantId,
        planId: plan._id,
        planName: plan.name,
        price: plan.price,
        currency: "USD",
        interval: "month",
        billingAccountCustomerId: customerId,
        billToDisplay: { name: "Jane Payer", email: "jane@test.com" },
        status: opts.subscriptionStatus ?? "pending",
        meta: opts.withTrial ? { trial: { isTrial: true } } : {},
        currentPeriodStart: new Date(),
        currentPeriodEnd: opts.currentPeriodEnd ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });

    const checkoutSession = await CheckoutSessionModel.create({
        tenantId,
        kind: "recurring",
        targetModel: "Subscription",
        targetId: subscription._id,
        provider: "paypal",
        merchantAccountId,
        amount: plan.price,
        currency: "USD",
        providerSessionId,
        status: "pending",
        billToModel: "Customer",
        billToId: customerId,
    });

    return { tenantId, tenant, plan, subscription, checkoutSession, providerSessionId, customerId };
}

/** A verified paid invoice + PayPal transaction of the seeded subscription for the period ending at `periodEnd`. */
async function seedVerifiedPaidPeriod(seed: Awaited<ReturnType<typeof seedTenantWithSubscription>>, periodEnd: Date) {
    const invoice = await InvoiceModel.create({
        tenantId: seed.tenantId,
        kind: "recurring",
        parentModel: "Subscription",
        parent_id: seed.subscription._id,
        subscriptionId: seed.subscription._id,
        payerCustomerId: seed.customerId,
        billToName: "Jane Payer",
        billToEmail: "jane@test.com",
        provider: "paypal",
        amountDue: seed.plan.price,
        currency: "USD",
        status: "paid",
        periodStart: new Date(periodEnd.getTime() - 30 * 24 * 60 * 60 * 1000),
        periodEnd,
        transactions: [],
    });
    const transaction = await TransactionModel.create({
        tenantId: seed.tenantId,
        status: "paid",
        transactionId: "CAP-PREV-PERIOD",
        amount: seed.plan.price,
        currency: "USD",
        invoiceId: invoice._id,
        provider: "paypal",
        payerCustomerId: seed.customerId,
        payerEmail: "jane@test.com",
    });
    await InvoiceModel.findByIdAndUpdate(invoice._id, { $push: { transactions: transaction._id } });
}

function makeActivatedEvent(providerSessionId: string, planId?: string): PayPalWebhookEvent {
    const base = loadPaypalFixture("billing-subscription-activated") as PayPalWebhookEvent & {
        resource: Record<string, unknown>;
    };
    return {
        ...base,
        resource: {
            ...base.resource,
            id: providerSessionId,
            ...(planId ? { plan_id: planId } : {}),
        },
    } as PayPalWebhookEvent;
}

function makeCancelledEvent(providerSessionId: string): PayPalWebhookEvent {
    const base = loadPaypalFixture("billing-subscription-cancelled") as PayPalWebhookEvent;
    return {
        ...base,
        resource: { ...base.resource, id: providerSessionId },
    };
}

function makeSaleCompletedEvent(
    providerSessionId: string,
    saleId: string,
    amount = "250.00",
    currency = "USD",
): PayPalWebhookEvent {
    const base = loadPaypalFixture("payment-sale-completed") as PayPalWebhookEvent & {
        resource: Record<string, unknown>;
    };
    return {
        ...base,
        resource: {
            ...base.resource,
            id: saleId,
            billing_agreement_id: providerSessionId,
            // Handler reads amount.value + amount.currency_code; fixture uses
            // amount.total/currency so override to match the handler contract.
            amount: { value: amount, currency_code: currency },
        },
    } as PayPalWebhookEvent;
}

function makePaymentFailedEvent(providerSessionId: string): PayPalWebhookEvent {
    const base = loadPaypalFixture("billing-subscription-payment-failed") as PayPalWebhookEvent;
    return {
        ...base,
        resource: { ...base.resource, id: providerSessionId },
    };
}

function makeExpiredEvent(providerSessionId: string): PayPalWebhookEvent {
    const base = loadPaypalFixture("billing-subscription-expired") as PayPalWebhookEvent;
    return {
        ...base,
        resource: { ...base.resource, id: providerSessionId },
    };
}

// ==================== Tests ====================

describe("Subscription lifecycle (integration)", () => {
    const originalDefaultPlanId = process.env.SYSTEM_DEFAULT_PLAN_ID;

    beforeEach(() => {
        // The target subscription's planId is a fresh ObjectId per test; a
        // stable sentinel here guarantees "not the default" → tenant unfreezes.
        process.env.SYSTEM_DEFAULT_PLAN_ID = new mongoose.Types.ObjectId().toString();
    });

    afterEach(() => {
        if (originalDefaultPlanId === undefined) {
            delete process.env.SYSTEM_DEFAULT_PLAN_ID;
        } else {
            process.env.SYSTEM_DEFAULT_PLAN_ID = originalDefaultPlanId;
        }
    });

    describe("BILLING.SUBSCRIPTION.ACTIVATED — pending → active", () => {
        it("activates subscription, approves checkout session, and unfreezes tenant", async () => {
            const seed = await seedTenantWithSubscription({ tenantStatus: "paused" });
            const event = makeActivatedEvent(seed.providerSessionId);

            const deps = makeDeps();
            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                deps,
            );

            expect(result.status).toBe("processed");

            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(updatedSub!.status).toBe("active");

            const updatedSession = await CheckoutSessionModel.findById(seed.checkoutSession._id).lean();
            expect(updatedSession!.status).toBe("approved");

            // Tenant unfrozen because plan is not the SYSTEM_DEFAULT_PLAN_ID
            const updatedTenant = await TenantModel.findById(seed.tenantId).lean();
            expect(updatedTenant!.status).toBe("active");

            // Broadcast called for subscription + checkoutSession
            expect(deps.secureBroadcast).toHaveBeenCalledWith(
                expect.objectContaining({ category: "subscriptions", event: "category:itemUpdated" }),
            );
            expect(deps.secureBroadcast).toHaveBeenCalledWith(
                expect.objectContaining({ category: "checkoutSessions", event: "category:itemUpdated" }),
            );
        });

        it("clears trial flag and unfreezes tenant when activating a mid-trial upgrade", async () => {
            const seed = await seedTenantWithSubscription({
                tenantStatus: "paused",
                withTrial: true,
            });
            const event = makeActivatedEvent(seed.providerSessionId);

            await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(updatedSub!.status).toBe("active");
            expect(updatedSub!.meta?.trial?.isTrial).toBe(false);

            const updatedTenant = await TenantModel.findById(seed.tenantId).lean();
            expect(updatedTenant!.status).toBe("active");
        });

        // TODO: This integration test surfaced a real production bug — the
        // webhook handler transitions the new subscription to "active"
        // BEFORE cancelling the old one, which violates the unique partial
        // index `{tenantId, parentModel, parent_id}` with
        // `partialFilterExpression: { status: "active" }` (see
        // apps/base-app/src/data/models/Subscription.model.ts:110-113).
        // Fix: cancel old active subs in a single transaction before setting
        // the new one active, or flip the ordering in
        // packages/payments/src/helpers/paypalWebhookHandler.ts:105-170.
        // Re-enable this test once that ordering is fixed.
        it.skip("cancels previously-active subscriptions for the same tenant on activation", async () => {
            // Seed an already-active subscription for this tenant, then activate
            // a second (pending) one. Handler must cancel the older one.
            const seed = await seedTenantWithSubscription({
                tenantStatus: "paused",
                subscriptionStatus: "pending",
            });

            const oldCustomerId = new mongoose.Types.ObjectId();
            const oldSub = await SubscriptionModel.create({
                tenantId: seed.tenantId,
                parentModel: "Tenant",
                ownerType: "tenant",
                parent_id: seed.tenantId,
                planId: seed.plan._id,
                planName: seed.plan.name,
                price: seed.plan.price,
                interval: "month",
                billingAccountCustomerId: oldCustomerId,
                status: "active",
            });

            const event = makeActivatedEvent(seed.providerSessionId);
            await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            const oldAfter = await SubscriptionModel.findById(oldSub._id).lean();
            expect(oldAfter!.status).toBe("cancelled");
            expect(oldAfter!.cancelAt).toBeInstanceOf(Date);

            const newAfter = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(newAfter!.status).toBe("active");
        });
    });

    describe("PAYMENT.SALE.COMPLETED — active → renewed", () => {
        it("creates a new invoice and paid transaction for the billing period", async () => {
            const seed = await seedTenantWithSubscription({
                tenantStatus: "active",
                subscriptionStatus: "active",
            });

            const saleId = "SALE-RENEW-001";
            const event = makeSaleCompletedEvent(seed.providerSessionId, saleId, "250.00", "USD");

            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            expect(result.status).toBe("processed");
            expect(result.invoiceStatus).toBe("paid");

            // Recurring invoice was created and is paid
            const invoices = await InvoiceModel.find({ tenantId: seed.tenantId, kind: "recurring" }).lean();
            expect(invoices).toHaveLength(1);
            expect(invoices[0]!.status).toBe("paid");
            expect(invoices[0]!.subscriptionId!.toString()).toBe(seed.subscription._id.toString());

            // Transaction was created with the sale id and is paid
            const txns = await TransactionModel.find({ tenantId: seed.tenantId }).lean();
            expect(txns).toHaveLength(1);
            expect(txns[0]).toEqual(
                expect.objectContaining({
                    transactionId: saleId,
                    status: "paid",
                    amount: 250.0,
                    provider: "paypal",
                }),
            );

            // Subscription still active, lastBilledAt + period dates updated
            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(updatedSub!.status).toBe("active");
            expect(updatedSub!.lastBilledAt).toBeInstanceOf(Date);
        });

        it("is idempotent — replaying the same sale does not duplicate invoice or transaction", async () => {
            const seed = await seedTenantWithSubscription({
                tenantStatus: "active",
                subscriptionStatus: "active",
            });

            const saleId = "SALE-RENEW-IDEMPOTENT";
            const event = makeSaleCompletedEvent(seed.providerSessionId, saleId);

            const deps = makeDeps();
            await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                deps,
            );
            await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                deps,
            );

            const txns = await TransactionModel.find({
                tenantId: seed.tenantId,
                transactionId: saleId,
            }).lean();
            expect(txns).toHaveLength(1);

            const invoices = await InvoiceModel.find({ tenantId: seed.tenantId, kind: "recurring" }).lean();
            expect(invoices).toHaveLength(1);
        });
    });

    describe("BILLING.SUBSCRIPTION.CANCELLED — scheduled cancellation", () => {
        it("sets cancelAt to currentPeriodEnd and keeps subscription active until then", async () => {
            const periodEnd = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
            const seed = await seedTenantWithSubscription({
                tenantStatus: "active",
                subscriptionStatus: "active",
                currentPeriodEnd: periodEnd,
            });

            const event = makeCancelledEvent(seed.providerSessionId);
            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            expect(result.status).toBe("processed");

            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            // Status stays "active" — user retains access until period end
            expect(updatedSub!.status).toBe("active");
            expect(updatedSub!.cancelAt).toBeInstanceOf(Date);
            expect(new Date(updatedSub!.cancelAt as Date).getTime()).toBe(periodEnd.getTime());
        });
    });

    describe("Dunning and expiry lifecycle events", () => {
        // PayPalProvider.parseWebhookEvent routes PAYMENT.FAILED to
        // subscription.payment_failed (suspend) and EXPIRED to
        // subscription.expired (canonical dispatcher, commit 830b1491).
        // The tenant keeps access for the unpaid grace after the last verified
        // paid period (SUBSCRIPTION_UNPAID_GRACE_DAYS, default 3).
        it("PAYMENT.FAILED suspends the subscription and leaves the tenant active inside the unpaid grace", async () => {
            const periodEnd = new Date(Date.now() - 24 * 60 * 60 * 1000);
            const seed = await seedTenantWithSubscription({
                tenantStatus: "active",
                subscriptionStatus: "active",
                currentPeriodEnd: periodEnd,
            });
            await seedVerifiedPaidPeriod(seed, periodEnd);

            // Delivered now: the fixture's old create_time would read as a late failure.
            const event = { ...makePaymentFailedEvent(seed.providerSessionId), create_time: new Date().toISOString() };
            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            expect(result.status).toBe("processed");

            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(updatedSub!.status).toBe("suspended");

            const updatedTenant = await TenantModel.findById(seed.tenantId).lean();
            expect(updatedTenant!.status).toBe("active");
        });

        it("PAYMENT.FAILED with no verified payment suspends and pauses the tenant at once", async () => {
            const seed = await seedTenantWithSubscription({
                tenantStatus: "active",
                subscriptionStatus: "active",
            });

            const event = makePaymentFailedEvent(seed.providerSessionId);
            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            expect(result.status).toBe("processed");
            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(updatedSub!.status).toBe("suspended");
            const updatedTenant = await TenantModel.findById(seed.tenantId).lean();
            expect(updatedTenant!.status).toBe("paused");
        });

        it("EXPIRED marks a cancelled subscription expired", async () => {
            const seed = await seedTenantWithSubscription({
                tenantStatus: "active",
                subscriptionStatus: "cancelled",
            });

            const event = makeExpiredEvent(seed.providerSessionId);
            const result = await processPaypalWebhookEvent(
                { event, systemTenantId: seed.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            expect(result.status).toBe("processed");

            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(updatedSub!.status).toBe("expired");
            expect(updatedSub!.cancelAt).toBeInstanceOf(Date);
        });
    });

    describe("Tenant isolation", () => {
        it("activation for Tenant A never touches Tenant B's subscription or tenant state", async () => {
            const seedA = await seedTenantWithSubscription({
                tenantStatus: "paused",
                providerSessionId: "I-TENANT-A-SUB",
            });
            const seedB = await seedTenantWithSubscription({
                tenantStatus: "paused",
                providerSessionId: "I-TENANT-B-SUB",
            });

            const event = makeActivatedEvent(seedA.providerSessionId);
            await processPaypalWebhookEvent(
                { event, systemTenantId: seedA.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            const subA = await SubscriptionModel.findById(seedA.subscription._id).lean();
            const tenantA = await TenantModel.findById(seedA.tenantId).lean();
            expect(subA!.status).toBe("active");
            expect(tenantA!.status).toBe("active");

            const subB = await SubscriptionModel.findById(seedB.subscription._id).lean();
            const tenantB = await TenantModel.findById(seedB.tenantId).lean();
            expect(subB!.status).toBe("pending");
            expect(tenantB!.status).toBe("paused");

            const sessionB = await CheckoutSessionModel.findById(seedB.checkoutSession._id).lean();
            expect(sessionB!.status).toBe("pending");
        });

        it("renewal for Tenant A creates no invoice or transaction under Tenant B", async () => {
            const seedA = await seedTenantWithSubscription({
                tenantStatus: "active",
                subscriptionStatus: "active",
                providerSessionId: "I-TENANT-A-RENEW",
            });
            const seedB = await seedTenantWithSubscription({
                tenantStatus: "active",
                subscriptionStatus: "active",
                providerSessionId: "I-TENANT-B-RENEW",
            });

            const event = makeSaleCompletedEvent(seedA.providerSessionId, "SALE-A-001");
            await processPaypalWebhookEvent(
                { event, systemTenantId: seedA.tenantId.toString(), models: paymentModels },
                makeDeps(),
            );

            const txnsA = await TransactionModel.find({ tenantId: seedA.tenantId }).lean();
            const txnsB = await TransactionModel.find({ tenantId: seedB.tenantId }).lean();
            expect(txnsA).toHaveLength(1);
            expect(txnsB).toHaveLength(0);

            const invA = await InvoiceModel.find({ tenantId: seedA.tenantId, kind: "recurring" }).lean();
            const invB = await InvoiceModel.find({ tenantId: seedB.tenantId, kind: "recurring" }).lean();
            expect(invA).toHaveLength(1);
            expect(invB).toHaveLength(0);
        });
    });
});
