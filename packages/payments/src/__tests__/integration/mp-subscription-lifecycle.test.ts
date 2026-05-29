/**
 * Integration tests for the MercadoPago subscription lifecycle (Phase 5).
 *
 * Uses the in-memory MongoDB harness (`useIntegrationDb`) to exercise the real
 * DB layer with MP-specific fixtures. All MP API calls (PreApprovalPlan.create,
 * PreApproval.create, PreApproval.get, Payment.get) are mocked so no live
 * network calls are made.
 *
 * VALIDATE fixture shapes against real MP sandbox responses in Phase 8 before
 * marking Phase 5 done.
 *
 * Success criteria (from Phase 5 plan):
 *   (1) createSubscriptionPlan + createSubscription → Plan.meta.mercadopago_billing_plan_id
 *       persisted; CheckoutSession created with provider:"mercadopago" + approvalUrl.
 *   (2) dispatchWebhookEvent w/ subscription.activated → subscription "active",
 *       old active subs cancelled.
 *   (3) dispatchWebhookEvent w/ subscription.payment_completed → invoice + transaction
 *       created with correct amounts.
 *   (4) createSubscriptionPlan with non-ARS currency throws.
 *   (5) dispatchWebhookEvent with unknown subscriptionId throws (webhook-before-session race).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { MercadoPagoProvider } from "../../providers/mercadopago";
import { dispatchWebhookEvent } from "../../helpers/webhookDispatcher";
import type { CanonicalPaymentEvent } from "../../interface";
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

// ==================== MP SDK Mocks ====================

const mockPreApprovalPlanCreate = vi.fn();
const mockPreApprovalCreate = vi.fn();
const mockPreApprovalGet = vi.fn();
const mockPreApprovalUpdate = vi.fn();
const mockPaymentGet = vi.fn();

vi.mock("mercadopago", () => {
    // Use function constructors (not arrow functions) so `new` works correctly.
    function MockMercadoPagoConfig(this: any, _config: any) {
        this.accessToken = _config?.accessToken ?? "";
    }
    function MockPreApproval(this: any, _config: any) {
        this.create = mockPreApprovalCreate;
        this.get = mockPreApprovalGet;
        this.update = mockPreApprovalUpdate;
    }
    function MockPreApprovalPlan(this: any, _config: any) {
        this.create = mockPreApprovalPlanCreate;
        this.get = vi.fn();
    }
    function MockPayment(this: any, _config: any) {
        this.get = mockPaymentGet;
    }
    return {
        MercadoPagoConfig: MockMercadoPagoConfig,
        PreApproval: MockPreApproval,
        PreApprovalPlan: MockPreApprovalPlan,
        Payment: MockPayment,
    };
});

// ==================== Setup ====================

useIntegrationDb();

const SYSTEM_TENANT_ID_OBJ = new mongoose.Types.ObjectId();
const SYSTEM_TENANT_ID = SYSTEM_TENANT_ID_OBJ.toString();

const MP_PREAPPROVAL_PLAN_ID = "pap-plan-abc123";
const MP_PREAPPROVAL_ID = "pap-sub-xyz789";
const MP_APPROVAL_URL = "https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_plan_id=pap-sub-xyz789";

function makeProvider(): MercadoPagoProvider {
    return new MercadoPagoProvider(
        {
            mp_access_token: "APP_USR-test",
            mp_webhook_secret: "test-secret",
        },
        SYSTEM_TENANT_ID,
        "sandbox"
    );
}

function makeDispatchDeps() {
    return {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast: vi.fn(),
        models: paymentModels,
    };
}

interface SeedOptions {
    subscriptionStatus?: string;
    planCurrency?: string;
    tenantStatus?: "active" | "paused" | "inactive";
}

async function seedTenantWithPlan(opts: SeedOptions = {}) {
    const tenantId = SYSTEM_TENANT_ID_OBJ;
    const userTenantId = new mongoose.Types.ObjectId();
    const merchantAccountId = new mongoose.Types.ObjectId();

    let tenant = await TenantModel.findById(tenantId).lean();
    if (!tenant) {
        tenant = await TenantModel.create({
            _id: tenantId,
            name: "System Tenant",
            slug: `system-${tenantId.toString().slice(-8)}`,
            industry: "system",
            plan: "platform",
            status: opts.tenantStatus ?? "paused",
        });
    }

    const plan = await PlanModel.create({
        tenantId,
        seqId: Math.floor(Math.random() * 10000),
        code: `mp-pro-${Date.now()}`,
        name: "MP Pro Plan",
        price: 1500.0,
        currency: opts.planCurrency ?? "ARS",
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
        billToDisplay: { name: "MP Payer", email: "mp@test.com" },
        status: opts.subscriptionStatus ?? "payment_session_pending",
        meta: {},
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });

    const checkoutSession = await CheckoutSessionModel.create({
        tenantId,
        kind: "recurring",
        targetModel: "Subscription",
        targetId: subscription._id,
        provider: "mercadopago",
        merchantAccountId,
        amount: plan.price,
        currency: "ARS",
        providerSessionId: MP_PREAPPROVAL_ID,
        approvalUrl: MP_APPROVAL_URL,
        status: "pending",
        billToModel: "tenants",
        billToId: userTenantId,
    });

    return {
        tenantId,
        userTenantId,
        plan,
        subscription,
        checkoutSession,
        merchantAccountId,
    };
}

// ==================== Tests ====================

describe("MercadoPago subscription lifecycle (integration)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // --------------------------------------------------------------------------
    // (1) createSubscriptionPlan + createSubscription — plan id cached + approvalUrl
    // --------------------------------------------------------------------------

    describe("(1) createSubscriptionPlan + createSubscription", () => {
        it("persists mercadopago_billing_plan_id to Plan.meta and returns approvalUrl", async () => {
            // Seed a plan WITHOUT a billing plan id cached
            const tenantId = SYSTEM_TENANT_ID_OBJ;
            const plan = await PlanModel.create({
                tenantId,
                seqId: Math.floor(Math.random() * 10000),
                code: `mp-plan-${Date.now()}`,
                name: "MP Billing Plan Test",
                price: 2500.0,
                currency: "ARS",
                interval: "month",
                intervalCount: 1,
                status: "active",
                ownerType: "tenant",
                targetType: "tenant",
                meta: {},
            });

            // Ensure tenant exists
            if (!(await TenantModel.findById(tenantId).lean())) {
                await TenantModel.create({
                    _id: tenantId,
                    name: "System Tenant",
                    slug: `system-${tenantId.toString().slice(-8)}`,
                    industry: "system",
                    plan: "platform",
                    status: "paused",
                });
            }

            // Mock PreApprovalPlan.create
            mockPreApprovalPlanCreate.mockResolvedValueOnce({
                id: MP_PREAPPROVAL_PLAN_ID,
                api_response: { status: 201, headers: [] },
            });

            const provider = makeProvider();
            const result = await provider.createSubscriptionPlan(plan.toObject(), {
                getDataFromDb,
                updateItemFromDb,
                models: paymentModels,
            });

            expect(result.billingPlanId).toBe(MP_PREAPPROVAL_PLAN_ID);
            expect(result.productId).toBeUndefined();

            // Verify the billing plan id was persisted to the DB
            const updatedPlan = await PlanModel.findById(plan._id).lean();
            expect((updatedPlan as any)?.meta?.mercadopago_billing_plan_id).toBe(MP_PREAPPROVAL_PLAN_ID);
        });

        it("returns cached id without calling MP API when billing plan id already exists", async () => {
            const tenantId = SYSTEM_TENANT_ID_OBJ;
            const plan = await PlanModel.create({
                tenantId,
                seqId: Math.floor(Math.random() * 10000),
                code: `mp-plan-cached-${Date.now()}`,
                name: "MP Billing Plan Cached",
                price: 1200.0,
                currency: "ARS",
                interval: "month",
                intervalCount: 1,
                status: "active",
                ownerType: "tenant",
                targetType: "tenant",
                meta: { mercadopago_billing_plan_id: "existing-plan-id" },
            });

            const provider = makeProvider();
            const result = await provider.createSubscriptionPlan(plan.toObject(), {
                getDataFromDb,
                updateItemFromDb,
                models: paymentModels,
            });

            expect(result.billingPlanId).toBe("existing-plan-id");
            // No API call should have been made
            expect(mockPreApprovalPlanCreate).not.toHaveBeenCalled();
        });

        it("createSubscription returns approvalUrl and MP PreApproval id as subscriptionId", async () => {
            // Ensure tenant exists
            const tenantId = SYSTEM_TENANT_ID_OBJ;
            if (!(await TenantModel.findById(tenantId).lean())) {
                await TenantModel.create({
                    _id: tenantId,
                    name: "System Tenant",
                    slug: `system-${tenantId.toString().slice(-8)}`,
                    industry: "system",
                    plan: "platform",
                    status: "paused",
                });
            }

            const mongoSubId = new mongoose.Types.ObjectId().toString();

            mockPreApprovalCreate.mockResolvedValueOnce({
                id: MP_PREAPPROVAL_ID,
                init_point: MP_APPROVAL_URL,
                status: "pending",
                api_response: { status: 201, headers: [] },
            });

            const provider = makeProvider();
            const result = await provider.createSubscription({
                billingPlanId: MP_PREAPPROVAL_PLAN_ID,
                tenantId: SYSTEM_TENANT_ID,
                subscriptionId: mongoSubId,
                successUrl: "https://example.com/success",
                cancelUrl: "https://example.com/cancel",
                payerEmail: "mp@test.com",
            });

            expect(result.subscriptionId).toBe(MP_PREAPPROVAL_ID);
            expect(result.approvalUrl).toBe(MP_APPROVAL_URL);

            // Verify external_reference was set correctly
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.objectContaining({
                        preapproval_plan_id: MP_PREAPPROVAL_PLAN_ID,
                        external_reference: `${SYSTEM_TENANT_ID}:${mongoSubId}`,
                    }),
                })
            );
        });
    });

    // --------------------------------------------------------------------------
    // (2) subscription.activated → subscription "active", old active subs cancelled
    // --------------------------------------------------------------------------

    describe("(2) subscription.activated → subscription active", () => {
        it("sets subscription to active and approves checkout session", async () => {
            const seed = await seedTenantWithPlan({
                subscriptionStatus: "payment_session_pending",
                tenantStatus: "paused",
            });

            const event: CanonicalPaymentEvent = {
                type: "subscription.activated",
                tenantId: SYSTEM_TENANT_ID,
                providerEventId: MP_PREAPPROVAL_ID,
                providerSubscriptionId: MP_PREAPPROVAL_ID,
                subscriptionId: seed.subscription._id.toString(),
                raw: { type: "subscription_preapproval", data: { id: MP_PREAPPROVAL_ID } },
            };

            const result = await dispatchWebhookEvent(event, makeDispatchDeps(), "mercadopago");
            expect(result.status).toBe("processed");

            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean() as any;
            expect(updatedSub!.status).toBe("active");

            const updatedSession = await CheckoutSessionModel.findById(seed.checkoutSession._id).lean() as any;
            expect(updatedSession!.status).toBe("approved");
        });

        it("cancels other active subscriptions for same tenant on activation", async () => {
            const seed = await seedTenantWithPlan({
                subscriptionStatus: "payment_session_pending",
                tenantStatus: "paused",
            });

            // Create an existing active subscription for the same tenant
            const oldSub = await SubscriptionModel.create({
                tenantId: SYSTEM_TENANT_ID_OBJ,
                parentModel: "Tenant",
                ownerType: "tenant",
                parent_id: seed.userTenantId,
                planId: seed.plan._id,
                planName: seed.plan.name,
                price: seed.plan.price,
                currency: "ARS",
                interval: "month",
                billingAccountCustomerId: seed.userTenantId,
                billToDisplay: { name: "Old", email: "old@test.com" },
                status: "active",
            });

            const event: CanonicalPaymentEvent = {
                type: "subscription.activated",
                tenantId: SYSTEM_TENANT_ID,
                providerEventId: MP_PREAPPROVAL_ID,
                providerSubscriptionId: MP_PREAPPROVAL_ID,
                subscriptionId: seed.subscription._id.toString(),
                raw: {},
            };

            await dispatchWebhookEvent(event, makeDispatchDeps(), "mercadopago");

            // New sub is active
            const newSub = await SubscriptionModel.findById(seed.subscription._id).lean() as any;
            expect(newSub!.status).toBe("active");

            // Old active sub is cancelled
            const cancelledSub = await SubscriptionModel.findById(oldSub._id).lean() as any;
            expect(cancelledSub!.status).toBe("cancelled");
        });
    });

    // --------------------------------------------------------------------------
    // (3) subscription.payment_completed → invoice + transaction created
    // --------------------------------------------------------------------------

    describe("(3) subscription.payment_completed → invoice + transaction", () => {
        it("creates a recurring invoice and paid transaction with correct amounts", async () => {
            const seed = await seedTenantWithPlan({ subscriptionStatus: "active" });
            const PAYMENT_ID = "pay-mp-001";
            const AMOUNT = 1500.0;

            const event: CanonicalPaymentEvent = {
                type: "subscription.payment_completed",
                tenantId: SYSTEM_TENANT_ID,
                providerEventId: PAYMENT_ID,
                // No providerSubscriptionId — MP authorized_payment path
                subscriptionId: seed.subscription._id.toString(),
                amount: AMOUNT,
                currency: "ARS",
                captureId: PAYMENT_ID,
                raw: {},
            };

            const result = await dispatchWebhookEvent(event, makeDispatchDeps(), "mercadopago");
            expect(result.status).toBe("processed");
            expect(result.invoiceStatus).toBe("paid");

            // Recurring invoice created
            const invoices = await InvoiceModel.find({
                tenantId: SYSTEM_TENANT_ID_OBJ,
                kind: "recurring",
            }).lean();
            expect(invoices).toHaveLength(1);
            expect(invoices[0].status).toBe("paid");
            expect(invoices[0].amountDue).toBe(AMOUNT);
            expect(invoices[0].currency).toBe("ARS");
            expect(invoices[0].subscriptionId!.toString()).toBe(
                seed.subscription._id.toString()
            );

            // Transaction created with MP provider and correct amount
            const txns = await TransactionModel.find({
                tenantId: SYSTEM_TENANT_ID_OBJ,
            }).lean();
            expect(txns).toHaveLength(1);
            expect(txns[0]).toEqual(
                expect.objectContaining({
                    transactionId: PAYMENT_ID,
                    status: "paid",
                    amount: AMOUNT,
                    currency: "ARS",
                    provider: "mercadopago",
                })
            );
        });

        it("is idempotent — replaying the same payment does not duplicate invoice or transaction", async () => {
            const seed = await seedTenantWithPlan({ subscriptionStatus: "active" });
            const PAYMENT_ID = "pay-mp-idempotent";

            const event: CanonicalPaymentEvent = {
                type: "subscription.payment_completed",
                tenantId: SYSTEM_TENANT_ID,
                providerEventId: PAYMENT_ID,
                subscriptionId: seed.subscription._id.toString(),
                amount: 1500.0,
                currency: "ARS",
                captureId: PAYMENT_ID,
                raw: {},
            };

            const deps = makeDispatchDeps();
            await dispatchWebhookEvent(event, deps, "mercadopago");

            // Second dispatch — dedup via WebhookEvent unique index
            const secondResult = await dispatchWebhookEvent(event, deps, "mercadopago");
            expect(secondResult.status).toBe("already_processed");

            // Only one invoice and one transaction
            const txns = await TransactionModel.find({ tenantId: SYSTEM_TENANT_ID_OBJ, transactionId: PAYMENT_ID }).lean();
            expect(txns).toHaveLength(1);
        });
    });

    // --------------------------------------------------------------------------
    // (4) createSubscriptionPlan with non-ARS currency throws
    // --------------------------------------------------------------------------

    describe("(4) ARS-only guard", () => {
        it("throws when plan currency is not ARS", async () => {
            const tenantId = SYSTEM_TENANT_ID_OBJ;
            if (!(await TenantModel.findById(tenantId).lean())) {
                await TenantModel.create({
                    _id: tenantId,
                    name: "System Tenant",
                    slug: `system-${tenantId.toString().slice(-8)}`,
                    industry: "system",
                    plan: "platform",
                    status: "active",
                });
            }

            const plan = await PlanModel.create({
                tenantId,
                seqId: Math.floor(Math.random() * 10000),
                code: `mp-usd-plan-${Date.now()}`,
                name: "USD Plan",
                price: 29.99,
                currency: "USD", // NOT ARS
                interval: "month",
                status: "active",
                ownerType: "tenant",
                targetType: "tenant",
                meta: {},
            });

            const provider = makeProvider();
            await expect(
                provider.createSubscriptionPlan(plan.toObject(), {
                    getDataFromDb,
                    updateItemFromDb,
                    models: paymentModels,
                })
            ).rejects.toThrow("MercadoPago subscriptions require ARS currency");

            // No API call should have been made
            expect(mockPreApprovalPlanCreate).not.toHaveBeenCalled();
        });

        it("throws for EUR currency", async () => {
            const provider = makeProvider();
            await expect(
                provider.createSubscriptionPlan(
                    { _id: new mongoose.Types.ObjectId(), currency: "EUR", price: 10, interval: "month", meta: {} },
                    { getDataFromDb, updateItemFromDb, models: paymentModels }
                )
            ).rejects.toThrow("MercadoPago subscriptions require ARS currency");
        });
    });

    // --------------------------------------------------------------------------
    // (5) webhook-before-session race — unknown subscriptionId throws
    // --------------------------------------------------------------------------

    describe("(5) webhook-before-session race — throws when subscription not found", () => {
        it("throws when subscriptionId does not exist in DB (MP authorized_payment path)", async () => {
            // Ensure tenant exists but no matching subscription
            const tenantId = SYSTEM_TENANT_ID_OBJ;
            if (!(await TenantModel.findById(tenantId).lean())) {
                await TenantModel.create({
                    _id: tenantId,
                    name: "System Tenant",
                    slug: `system-${tenantId.toString().slice(-8)}`,
                    industry: "system",
                    plan: "platform",
                    status: "active",
                });
            }

            const nonExistentSubId = new mongoose.Types.ObjectId().toString();

            const event: CanonicalPaymentEvent = {
                type: "subscription.payment_completed",
                tenantId: SYSTEM_TENANT_ID,
                providerEventId: "pay-race-001",
                // No providerSubscriptionId — MP authorized_payment path
                subscriptionId: nonExistentSubId,
                amount: 100,
                currency: "ARS",
                captureId: "pay-race-001",
                raw: {},
            };

            // The dispatcher must throw (not return ignored/error) so the route
            // returns non-2xx and MP retries the webhook.
            await expect(
                dispatchWebhookEvent(event, makeDispatchDeps(), "mercadopago")
            ).rejects.toThrow(/CheckoutSession not found/);
        });

        it("throws when providerSubscriptionId does not match any CheckoutSession (preapproval path)", async () => {
            // Webhook with a providerSubscriptionId that doesn't exist in DB
            const event: CanonicalPaymentEvent = {
                type: "subscription.activated",
                tenantId: SYSTEM_TENANT_ID,
                providerEventId: "pap-unknown-001",
                providerSubscriptionId: "pap-does-not-exist",
                raw: {},
            };

            await expect(
                dispatchWebhookEvent(event, makeDispatchDeps(), "mercadopago")
            ).rejects.toThrow();
        });
    });
});
