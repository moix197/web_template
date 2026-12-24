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
import type { SubscriptionStatus } from "@moix197/helpers";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { MercadoPagoProvider } from "../../providers/mercadopago";
import { dispatchWebhookEvent } from "../../helpers/webhookDispatcher";
import { calculateProratedCharge } from "../../helpers/proration";
import type { CanonicalPaymentEvent } from "../../interface";
import { readStringField } from "../../documents";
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
const mockPreferenceCreate = vi.fn();

vi.mock("mercadopago", () => {
    // Constructible classes (not arrow functions) so `new` works correctly.
    class MockMercadoPagoConfig {
        accessToken: string;
        constructor(_config?: { accessToken?: string }) {
            this.accessToken = _config?.accessToken ?? "";
        }
    }
    class MockPreApproval {
        create = mockPreApprovalCreate;
        get = mockPreApprovalGet;
        update = mockPreApprovalUpdate;
    }
    class MockPreApprovalPlan {
        create = mockPreApprovalPlanCreate;
        get = vi.fn();
    }
    class MockPayment {
        get = mockPaymentGet;
    }
    class MockPreference {
        create = mockPreferenceCreate;
    }
    return {
        MercadoPagoConfig: MockMercadoPagoConfig,
        PreApproval: MockPreApproval,
        PreApprovalPlan: MockPreApprovalPlan,
        Payment: MockPayment,
        Preference: MockPreference,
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
    subscriptionStatus?: SubscriptionStatus;
    planCurrency?: string;
    tenantStatus?: "active" | "paused" | "inactive";
    /** subscription.meta (an upgrade stores its proration here). */
    subscriptionMeta?: Record<string, unknown>;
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
        meta: opts.subscriptionMeta ?? {},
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
        it("is a no-op for MP: returns sentinel billingPlanId, makes no PreApprovalPlan.create call, persists nothing", async () => {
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

            const provider = makeProvider();
            const result = await provider.createSubscriptionPlan(plan.toObject(), {
                getDataFromDb,
                updateItemFromDb,
                models: paymentModels,
                backUrl: "https://example.com/payments/success",
            });

            // No-plan hosted flow: sentinel id, no PreApprovalPlan API call, no persistence.
            expect(result.billingPlanId).toBe("mp-noop");
            expect(result.productId).toBeUndefined();
            expect(mockPreApprovalPlanCreate).not.toHaveBeenCalled();

            const updatedPlan = await PlanModel.findById(plan._id).lean();
            expect(readStringField(updatedPlan?.meta, "mercadopago_billing_plan_id")).toBeUndefined();
        });

        it("no-op ignores any pre-existing plan.meta and never calls the MP API", async () => {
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
                backUrl: "https://example.com/payments/success",
            });

            expect(result.billingPlanId).toBe("mp-noop");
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
                plan: { name: "MP Pro Plan", price: 1500, currency: "ARS", interval: "month", intervalCount: 1 },
            });

            expect(result.subscriptionId).toBe(MP_PREAPPROVAL_ID);
            expect(result.approvalUrl).toBe(MP_APPROVAL_URL);

            // No-plan hosted flow: inline auto_recurring + status:"pending",
            // external_reference + payer_email present, NO preapproval_plan_id.
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.objectContaining({
                        auto_recurring: expect.objectContaining({
                            frequency: 1,
                            frequency_type: "months",
                            transaction_amount: 1500,
                            currency_id: "ARS",
                        }),
                        reason: "MP Pro Plan",
                        status: "pending",
                        external_reference: `${SYSTEM_TENANT_ID}:${mongoSubId}`,
                        payer_email: "mp@test.com",
                    }),
                })
            );
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.not.objectContaining({ preapproval_plan_id: expect.anything() }),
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

            const updatedSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(updatedSub!.status).toBe("active");

            const updatedSession = await CheckoutSessionModel.findById(seed.checkoutSession._id).lean();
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
            // The plan being replaced predates the new checkout (a NEWER active
            // subscription would win and the activation would be refused).
            await SubscriptionModel.collection.updateOne(
                { _id: oldSub._id },
                { $set: { createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
            );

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
            const newSub = await SubscriptionModel.findById(seed.subscription._id).lean();
            expect(newSub!.status).toBe("active");

            // Old active sub is cancelled
            const cancelledSub = await SubscriptionModel.findById(oldSub._id).lean();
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
            expect(invoices[0]!.status).toBe("paid");
            expect(invoices[0]!.amountDue).toBe(AMOUNT);
            expect(invoices[0]!.currency).toBe("ARS");
            expect(invoices[0]!.subscriptionId!.toString()).toBe(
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
                    backUrl: "https://example.com/payments/success",
                })
            ).rejects.toThrow("MercadoPago subscriptions require ARS currency");

            // No API call should have been made
            expect(mockPreApprovalPlanCreate).not.toHaveBeenCalled();
        });

        it("throws for EUR currency", async () => {
            const provider = makeProvider();
            await expect(
                provider.createSubscriptionPlan(
                    { _id: new mongoose.Types.ObjectId(), name: "Plan", currency: "EUR", price: 10, interval: "month", meta: {} },
                    { getDataFromDb, updateItemFromDb, models: paymentModels, backUrl: "https://example.com/payments/success" }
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

    // --------------------------------------------------------------------------
    // (6) Phase 6 — Upgrade: prorated two-cycle PreApproval
    // --------------------------------------------------------------------------

    describe("(6) Phase 6 — upgrade: Option B two-redirect prorated subscription", () => {
        it("createSubscription with proration: recurring PreApprovalPlan at FULL price + free_trial, plus one-off Preference for prorated amount; returns both URLs", async () => {
            // Seed an active subscription so we have period dates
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

            const mongoSubId = new mongoose.Types.ObjectId().toString();
            const PRORATED_PREAPPROVAL_ID = "pap-prorated-sub-001";
            const PRORATED_APPROVAL_URL = "https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_plan_id=pap-prorated-sub-001";
            const PRORATION_CHECKOUT_URL = "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-prorated-001";

            // Set fixed clock for deterministic proration calculation
            const periodStart = new Date(2026, 0, 1);  // Jan 1
            const periodEnd   = new Date(2026, 0, 31); // Jan 31
            vi.setSystemTime(new Date(2026, 0, 16));   // Jan 16 → 15 days remaining

            const proration = calculateProratedCharge({
                oldPlanPrice: 100,
                newPlanPrice: 200,
                interval: "month",
                intervalCount: 1,
                currentPeriodStart: periodStart,
                currentPeriodEnd: periodEnd,
            });

            // Known example: proratedAmount = (200-100) × (15/30) = 50
            expect(proration.proratedAmount).toBe(50);
            expect(proration.daysRemaining).toBe(15);

            // Mock 1: one-off Preference for prorated amount
            mockPreferenceCreate.mockResolvedValueOnce({
                id: "pref-prorated-001",
                init_point: PRORATION_CHECKOUT_URL,
                api_response: { status: 201, headers: [] },
            });

            // Mock 2: PreApproval (no-plan hosted flow, inline auto_recurring + free_trial)
            mockPreApprovalCreate.mockResolvedValueOnce({
                id: PRORATED_PREAPPROVAL_ID,
                init_point: PRORATED_APPROVAL_URL,
                status: "pending",
                api_response: { status: 201, headers: [] },
            });

            const provider = makeProvider();
            const plan = {
                _id: new mongoose.Types.ObjectId(),
                name: "Pro Plan",
                price: 200,
                currency: "ARS",
                interval: "month",
                intervalCount: 1,
                meta: {},
            };

            const result = await provider.createSubscription({
                billingPlanId: MP_PREAPPROVAL_PLAN_ID, // base plan (for non-prorated subs)
                tenantId: SYSTEM_TENANT_ID,
                subscriptionId: mongoSubId,
                successUrl: "https://example.com/success",
                cancelUrl: "https://example.com/cancel",
                payerEmail: "test@example.com",
                plan,
                proration,
            });

            // Both URLs returned
            expect(result.subscriptionId).toBe(PRORATED_PREAPPROVAL_ID);
            expect(result.approvalUrl).toBe(PRORATED_APPROVAL_URL);
            expect(result.prorationChargeUrl).toBe(PRORATION_CHECKOUT_URL);

            // (A) No-plan hosted flow: NO dynamic PreApprovalPlan is created.
            expect(mockPreApprovalPlanCreate).not.toHaveBeenCalled();

            // (B) One-off Preference MUST have been created for proratedAmount (50)
            // with the :proration suffix in external_reference
            expect(mockPreferenceCreate).toHaveBeenCalledTimes(1);
            expect(mockPreferenceCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.objectContaining({
                        items: expect.arrayContaining([
                            expect.objectContaining({
                                unit_price: 50, // proratedAmount
                                currency_id: "ARS",
                            }),
                        ]),
                        external_reference: `${SYSTEM_TENANT_ID}:${mongoSubId}:proration`,
                    }),
                })
            );

            // (C) PreApproval carries inline auto_recurring at FULL plan.price (200)
            // with free_trial for daysRemaining — NO preapproval_plan_id.
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.objectContaining({
                        auto_recurring: expect.objectContaining({
                            transaction_amount: 200,
                            currency_id: "ARS",
                            free_trial: expect.objectContaining({
                                frequency: 15,         // daysRemaining
                                frequency_type: "days",
                            }),
                        }),
                        status: "pending",
                        external_reference: `${SYSTEM_TENANT_ID}:${mongoSubId}`,
                    }),
                })
            );
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.not.objectContaining({ preapproval_plan_id: expect.anything() }),
                })
            );

            vi.useRealTimers();
        });

        it("prorated payment webhook (payment topic, :proration suffix, approved) records a transaction against the subscription", async () => {
            const PRORATION_PAYMENT_ID = "pay-proration-mp-001";
            const PRORATION_AMOUNT = 50.0;
            // Seed an upgraded subscription the way /api/payments/subscription leaves
            // it: the upgrade persists its proration in meta, and the payment
            // sufficiency gate accepts the charge against meta.proratedAmount.
            const seed = await seedTenantWithPlan({
                subscriptionStatus: "active",
                subscriptionMeta: { proratedAmount: PRORATION_AMOUNT, daysRemaining: 15, totalDays: 30 },
            });

            // Simulate the `payment` webhook body that MP sends for a Checkout Pro Preference
            const webhookBody = {
                type: "payment",
                data: { id: PRORATION_PAYMENT_ID },
            };

            // Mock: Payment.get returns an approved payment with :proration external_reference
            mockPaymentGet.mockResolvedValueOnce({
                id: parseInt(PRORATION_PAYMENT_ID.replace("pay-proration-mp-", ""), 10) || 1,
                status: "approved",
                transaction_amount: PRORATION_AMOUNT,
                currency_id: "ARS",
                external_reference: `${SYSTEM_TENANT_ID}:${seed.subscription._id.toString()}:proration`,
            });

            const provider = makeProvider();
            const canonicalEvent = await provider.parseWebhookEvent(
                {},
                webhookBody,
                { systemTenantId: SYSTEM_TENANT_ID, models: paymentModels, getDataFromDb }
            );

            // Must resolve to subscription.payment_completed with subscriptionId
            expect(canonicalEvent.type).toBe("subscription.payment_completed");
            expect(canonicalEvent.subscriptionId).toBe(seed.subscription._id.toString());
            expect(canonicalEvent.amount).toBe(PRORATION_AMOUNT);
            expect(canonicalEvent.currency).toBe("ARS");

            // Dispatch the event — should create invoice + transaction
            const dispatchResult = await dispatchWebhookEvent(
                canonicalEvent,
                makeDispatchDeps(),
                "mercadopago"
            );
            expect(dispatchResult.status).toBe("processed");
            expect(dispatchResult.invoiceStatus).toBe("paid");

            // Verify transaction was recorded with the proration payment id
            const txns = await TransactionModel.find({
                tenantId: SYSTEM_TENANT_ID_OBJ,
            }).lean();
            expect(txns).toHaveLength(1);
            expect(txns[0]).toEqual(
                expect.objectContaining({
                    amount: PRORATION_AMOUNT,
                    currency: "ARS",
                    provider: "mercadopago",
                })
            );
        });

        it("prorated payment webhook — idempotent: replaying the same proration payment does not duplicate transaction", async () => {
            const seed = await seedTenantWithPlan({ subscriptionStatus: "active" });
            const PRORATION_PAYMENT_ID = "pay-proration-idempotent-001";

            mockPaymentGet.mockResolvedValue({
                id: 999,
                status: "approved",
                transaction_amount: 50,
                currency_id: "ARS",
                external_reference: `${SYSTEM_TENANT_ID}:${seed.subscription._id.toString()}:proration`,
            });

            const provider = makeProvider();
            const event1 = await provider.parseWebhookEvent(
                {},
                { type: "payment", data: { id: PRORATION_PAYMENT_ID } },
                { systemTenantId: SYSTEM_TENANT_ID, models: paymentModels, getDataFromDb }
            );

            const deps = makeDispatchDeps();
            await dispatchWebhookEvent(event1, deps, "mercadopago");

            // Second dispatch — same providerEventId → already_processed
            const event2 = await provider.parseWebhookEvent(
                {},
                { type: "payment", data: { id: PRORATION_PAYMENT_ID } },
                { systemTenantId: SYSTEM_TENANT_ID, models: paymentModels, getDataFromDb }
            );
            const second = await dispatchWebhookEvent(event2, deps, "mercadopago");
            expect(second.status).toBe("already_processed");

            const txns = await TransactionModel.find({ tenantId: SYSTEM_TENANT_ID_OBJ }).lean();
            expect(txns).toHaveLength(1);
        });

        it("prorated payment webhook — non-proration external_reference → ignored", async () => {
            const seed = await seedTenantWithPlan({ subscriptionStatus: "active" });

            // Payment with external_reference WITHOUT :proration suffix → ignored
            mockPaymentGet.mockResolvedValueOnce({
                id: 12345,
                status: "approved",
                transaction_amount: 100,
                currency_id: "ARS",
                external_reference: `${SYSTEM_TENANT_ID}:${seed.subscription._id.toString()}`,
            });

            const provider = makeProvider();
            const event = await provider.parseWebhookEvent(
                {},
                { type: "payment", data: { id: "pay-no-proration-001" } },
                { systemTenantId: SYSTEM_TENANT_ID, models: paymentModels, getDataFromDb }
            );

            expect(event.type).toBe("ignored");
        });

        it("rejected proration payment webhook → subscription.payment_failed → subscription suspended", async () => {
            // Seed an active subscription that will be suspended when the prorated
            // upgrade charge is rejected by MercadoPago.
            const seed = await seedTenantWithPlan({ subscriptionStatus: "active" });
            const REJECTED_PAYMENT_ID = "pay-proration-rejected-001";

            // Mock: Payment.get returns a REJECTED payment with :proration external_reference
            mockPaymentGet.mockResolvedValueOnce({
                id: 222333,
                status: "rejected",
                transaction_amount: 50.0,
                currency_id: "ARS",
                external_reference: `${SYSTEM_TENANT_ID}:${seed.subscription._id.toString()}:proration`,
            });

            const provider = makeProvider();
            const canonicalEvent = await provider.parseWebhookEvent(
                {},
                { type: "payment", data: { id: REJECTED_PAYMENT_ID } },
                { systemTenantId: SYSTEM_TENANT_ID, models: paymentModels, getDataFromDb }
            );

            // Rejected proration payment → payment_failed with our subscription _id
            expect(canonicalEvent.type).toBe("subscription.payment_failed");
            expect(canonicalEvent.subscriptionId).toBe(seed.subscription._id.toString());
            expect(canonicalEvent.providerSubscriptionId).toBeUndefined();

            // Dispatch → dispatchSubscriptionSuspended resolves the subscription by
            // _id (no providerSubscriptionId) and sets status to "suspended".
            const dispatchResult = await dispatchWebhookEvent(
                canonicalEvent,
                makeDispatchDeps(),
                "mercadopago"
            );
            expect(dispatchResult.status).toBe("processed");

            const updatedSub = (await SubscriptionModel.findById(
                seed.subscription._id
            ).lean());
            expect(updatedSub!.status).toBe("suspended");
        });

        it("createSubscription WITHOUT proration uses inline auto_recurring (no plan binding, no free_trial)", async () => {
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
                payerEmail: "test@example.com",
                plan: { name: "Pro", price: 200, currency: "ARS", interval: "month", intervalCount: 1 },
                // No proration — standard new subscription
            });

            expect(result.subscriptionId).toBe(MP_PREAPPROVAL_ID);

            // No PreApprovalPlan should have been created (no-plan hosted flow)
            expect(mockPreApprovalPlanCreate).not.toHaveBeenCalled();

            // PreApproval carries inline auto_recurring, NO preapproval_plan_id, NO free_trial
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.objectContaining({
                        auto_recurring: expect.objectContaining({
                            frequency: 1,
                            frequency_type: "months",
                            transaction_amount: 200,
                            currency_id: "ARS",
                        }),
                        status: "pending",
                    }),
                })
            );
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.not.objectContaining({ preapproval_plan_id: expect.anything() }),
                })
            );
        });

        it("createSubscription with proration and daysRemaining=0 omits free_trial (no plan binding)", async () => {
            // When daysRemaining=0, no proration charge is needed and no free_trial is sent
            const mongoSubId = new mongoose.Types.ObjectId().toString();

            mockPreApprovalCreate.mockResolvedValueOnce({
                id: MP_PREAPPROVAL_ID,
                init_point: MP_APPROVAL_URL,
                status: "pending",
                api_response: { status: 201, headers: [] },
            });

            const provider = makeProvider();
            const zeroDayProration = {
                proratedAmount: 0,
                daysRemaining: 0,
                totalDays: 30,
                dailyRate: 0,
            };

            await provider.createSubscription({
                billingPlanId: MP_PREAPPROVAL_PLAN_ID,
                tenantId: SYSTEM_TENANT_ID,
                subscriptionId: mongoSubId,
                successUrl: "https://example.com/success",
                cancelUrl: "https://example.com/cancel",
                payerEmail: "test@example.com",
                plan: { name: "Pro", price: 200, currency: "ARS", interval: "month", intervalCount: 1 },
                proration: zeroDayProration,
            });

            // daysRemaining=0 → no PreApprovalPlan, inline auto_recurring WITHOUT free_trial
            expect(mockPreApprovalPlanCreate).not.toHaveBeenCalled();
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.objectContaining({
                        auto_recurring: expect.not.objectContaining({ free_trial: expect.anything() }),
                        status: "pending",
                    }),
                })
            );
            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.not.objectContaining({ preapproval_plan_id: expect.anything() }),
                })
            );
        });
    });

    // --------------------------------------------------------------------------
    // (7) Phase 6 — Downgrade: cancelAt set + scheduled subscription created
    // --------------------------------------------------------------------------

    describe("(7) Phase 6 — downgrade: cancelAt + scheduled subscription", () => {
        it("downgrade seeds: active subscription gets cancelAt; new scheduled subscription has correct scheduledActivationDate", async () => {
            // Seed an active subscription with known period end
            const periodEnd = new Date(2026, 1, 28); // Feb 28 — future cancellation date
            const tenantId = SYSTEM_TENANT_ID_OBJ;
            const userTenantId = new mongoose.Types.ObjectId();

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

            const activePlan = await PlanModel.create({
                tenantId,
                seqId: Math.floor(Math.random() * 10000),
                code: `mp-active-plan-${Date.now()}`,
                name: "Pro Plan ARS",
                price: 1500,
                currency: "ARS",
                interval: "month",
                intervalCount: 1,
                status: "active",
                ownerType: "tenant",
                targetType: "tenant",
                meta: {},
            });

            const activeSub = await SubscriptionModel.create({
                tenantId,
                parentModel: "Tenant",
                ownerType: "tenant",
                parent_id: userTenantId,
                planId: activePlan._id,
                planName: activePlan.name,
                price: 1500,
                currency: "ARS",
                interval: "month",
                intervalCount: 1,
                billingAccountCustomerId: userTenantId,
                billToDisplay: { name: "Downgrade User", email: "downgrade@test.com" },
                status: "active",
                currentPeriodStart: new Date(2026, 0, 28),
                currentPeriodEnd: periodEnd,
                meta: {},
            });

            // Simulate the downgrade path from subscription/route.ts:
            // (1) Set cancelAt on active subscription
            await updateItemFromDb({
                category: "subscriptions",
                id: activeSub._id.toString(),
                data: { cancelAt: activeSub.currentPeriodEnd },
                models: paymentModels,
            });

            // (2) Create scheduled subscription for the lower-price plan
            const newPlan = await PlanModel.create({
                tenantId,
                seqId: Math.floor(Math.random() * 10000),
                code: `mp-basic-plan-${Date.now()}`,
                name: "Basic Plan ARS",
                price: 500,
                currency: "ARS",
                interval: "month",
                intervalCount: 1,
                status: "active",
                ownerType: "tenant",
                targetType: "tenant",
                meta: {},
            });

            const scheduledSub = await addItemToDb({
                category: "subscriptions",
                data: {
                    tenantId: SYSTEM_TENANT_ID_OBJ,
                    parentModel: "Tenant",
                    parent_id: userTenantId,
                    planId: newPlan._id,
                    planName: newPlan.name,
                    price: newPlan.price,
                    currency: newPlan.currency,
                    interval: newPlan.interval,
                    intervalCount: newPlan.intervalCount || 1,
                    billingAccountCustomerId: userTenantId,
                    billToDisplay: { name: "Downgrade User", email: "downgrade@test.com" },
                    status: "scheduled",
                    scheduledActivationDate: periodEnd,
                    ownerType: "tenant",
                },
                models: paymentModels,
            });

            // Assertions: cancelAt set on active sub
            const updatedActiveSub = await SubscriptionModel.findById(activeSub._id).lean();
            expect(updatedActiveSub!.cancelAt).toBeDefined();
            expect(updatedActiveSub!.cancelAt?.getTime()).toBe(periodEnd.getTime());

            // Assertions: scheduled subscription created with correct date and status
            const createdScheduledSub = await SubscriptionModel.findById(scheduledSub._id).lean();
            expect(createdScheduledSub).not.toBeNull();
            expect(createdScheduledSub!.status).toBe("scheduled");
            expect(createdScheduledSub!.planId.toString()).toBe(newPlan._id.toString());
            expect(createdScheduledSub!.price).toBe(500);
            // scheduledActivationDate must equal the active subscription's periodEnd
            expect(createdScheduledSub!.scheduledActivationDate?.getTime()).toBe(
                periodEnd.getTime()
            );

            // No MP API calls should be made for a downgrade (purely local DB operations)
            expect(mockPreApprovalPlanCreate).not.toHaveBeenCalled();
            expect(mockPreApprovalCreate).not.toHaveBeenCalled();
        });
    });
});
