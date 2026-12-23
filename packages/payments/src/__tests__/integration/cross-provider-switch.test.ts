/**
 * Integration test: cross-provider subscription switch.
 *
 * Seeds an active PayPal subscription for a tenant, then dispatches an MP
 * `subscription.activated` canonical event for the same tenant. Asserts that:
 *   1. The PayPal subscription is cancelled (cancel-all-active-subs sweep).
 *   2. The newly activated MP subscription is set to active.
 *   3. The sweep does NOT re-cancel the newly activated MP subscription itself
 *      (race guard: the query excludes the new subscription's own _id).
 *
 * This works without any provider-specific code because:
 *   - `dispatchSubscriptionActivated` queries subscriptions by tenantId +
 *     parent_id + status:"active" + `_id:{$ne:newSub._id}` — NOT by provider.
 *   - The cross-provider switch is therefore a consequence of this general
 *     "cancel all other active subs for this owner on activation" invariant.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { dispatchWebhookEvent } from "../../helpers/webhookDispatcher";
import type { CanonicalPaymentEvent } from "../../interface";
import { useIntegrationDb } from "./setup";
import {
    paymentModels,
    TenantModel,
    PlanModel,
    SubscriptionModel,
    CheckoutSessionModel,
} from "./models";

useIntegrationDb();

// ==================== Setup ====================

const SYSTEM_TENANT_ID_OBJ = new mongoose.Types.ObjectId();
const SYSTEM_TENANT_ID = SYSTEM_TENANT_ID_OBJ.toString();

const MP_PREAPPROVAL_ID = "pap-cross-switch-xyz789";
const MP_APPROVAL_URL = "https://www.mercadopago.com.ar/subscriptions/checkout?id=pap-cross-switch-xyz789";
const PAYPAL_SUB_ID = "I-PAYPAL-ACTIVE-001";

function makeDispatchDeps() {
    return {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast: vi.fn(),
        models: paymentModels,
    };
}

async function ensureTenant() {
    let tenant = await TenantModel.findById(SYSTEM_TENANT_ID_OBJ).lean();
    if (!tenant) {
        tenant = await TenantModel.create({
            _id: SYSTEM_TENANT_ID_OBJ,
            name: "Cross-Switch Tenant",
            slug: `cross-switch-${SYSTEM_TENANT_ID_OBJ.toString().slice(-8)}`,
            industry: "system",
            plan: "platform",
            status: "active",
        });
    }
    return tenant;
}

interface SeedPayPalSubOptions {
    userTenantId?: mongoose.Types.ObjectId;
}

/**
 * Seed an active PayPal subscription for the system tenant.
 * Represents a customer who currently has a PayPal billing agreement in place.
 */
async function seedActivePayPalSubscription(opts: SeedPayPalSubOptions = {}) {
    const userTenantId = opts.userTenantId ?? new mongoose.Types.ObjectId();
    const merchantAccountId = new mongoose.Types.ObjectId();

    const plan = await PlanModel.create({
        tenantId: SYSTEM_TENANT_ID_OBJ,
        seqId: Math.floor(Math.random() * 100000),
        code: `paypal-plan-${Date.now()}`,
        name: "PayPal Starter Plan",
        price: 29.99,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        status: "active",
        ownerType: "tenant",
        targetType: "tenant",
        meta: {},
    });

    const paypalSub = await SubscriptionModel.create({
        tenantId: SYSTEM_TENANT_ID_OBJ,
        parentModel: "Tenant",
        ownerType: "tenant",
        parent_id: userTenantId,
        planId: plan._id,
        planName: plan.name,
        price: plan.price,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        billingAccountCustomerId: userTenantId,
        billToDisplay: { name: "PayPal User", email: "paypal@test.com" },
        status: "active",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        meta: {},
    });

    const paypalCheckoutSession = await CheckoutSessionModel.create({
        tenantId: SYSTEM_TENANT_ID_OBJ,
        kind: "recurring",
        targetModel: "Subscription",
        targetId: paypalSub._id,
        provider: "paypal",
        merchantAccountId,
        amount: plan.price,
        currency: "USD",
        providerSessionId: PAYPAL_SUB_ID,
        approvalUrl: "https://www.paypal.com/agreement/approve?token=TOKEN-001",
        status: "approved",
        billToModel: "tenants",
        billToId: userTenantId,
    });

    return { plan, paypalSub, paypalCheckoutSession, userTenantId, merchantAccountId };
}

/**
 * Seed a pending MP subscription for the same userTenantId (the customer
 * initiating the switch). This represents the new subscription record created
 * at checkout time, before the MP activation webhook arrives.
 */
async function seedPendingMpSubscription(
    userTenantId: mongoose.Types.ObjectId,
    merchantAccountId: mongoose.Types.ObjectId
) {
    const mpPlan = await PlanModel.create({
        tenantId: SYSTEM_TENANT_ID_OBJ,
        seqId: Math.floor(Math.random() * 100000),
        code: `mp-plan-${Date.now()}`,
        name: "MP Pro Plan",
        price: 1500.0,
        currency: "ARS",
        interval: "month",
        intervalCount: 1,
        status: "active",
        ownerType: "tenant",
        targetType: "tenant",
        meta: {},
    });

    const mpSub = await SubscriptionModel.create({
        tenantId: SYSTEM_TENANT_ID_OBJ,
        parentModel: "Tenant",
        ownerType: "tenant",
        parent_id: userTenantId,
        planId: mpPlan._id,
        planName: mpPlan.name,
        price: mpPlan.price,
        currency: "ARS",
        interval: "month",
        intervalCount: 1,
        billingAccountCustomerId: userTenantId,
        billToDisplay: { name: "MP User", email: "mp@test.com" },
        status: "payment_session_pending",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        meta: {},
    });

    const mpCheckoutSession = await CheckoutSessionModel.create({
        tenantId: SYSTEM_TENANT_ID_OBJ,
        kind: "recurring",
        targetModel: "Subscription",
        targetId: mpSub._id,
        provider: "mercadopago",
        merchantAccountId,
        amount: mpPlan.price,
        currency: "ARS",
        providerSessionId: MP_PREAPPROVAL_ID,
        approvalUrl: MP_APPROVAL_URL,
        status: "pending",
        billToModel: "tenants",
        billToId: userTenantId,
    });

    return { mpPlan, mpSub, mpCheckoutSession };
}

// ==================== Tests ====================

describe("Cross-provider subscription switch (integration)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("activating MP sub cancels active PayPal sub for same tenant — cross-provider switch", async () => {
        await ensureTenant();
        const { paypalSub, userTenantId, merchantAccountId } = await seedActivePayPalSubscription();
        const { mpSub } = await seedPendingMpSubscription(userTenantId, merchantAccountId);

        // Verify initial state: PayPal active, MP pending
        const initialPaypal = await SubscriptionModel.findById(paypalSub._id).lean();
        expect(initialPaypal!.status).toBe("active");
        const initialMp = await SubscriptionModel.findById(mpSub._id).lean();
        expect(initialMp!.status).toBe("payment_session_pending");

        // Dispatch an MP subscription.activated event for the new MP sub
        const event: CanonicalPaymentEvent = {
            type: "subscription.activated",
            tenantId: SYSTEM_TENANT_ID,
            providerEventId: MP_PREAPPROVAL_ID,
            providerSubscriptionId: MP_PREAPPROVAL_ID,
            subscriptionId: mpSub._id.toString(),
            raw: { type: "subscription_preapproval", data: { id: MP_PREAPPROVAL_ID } },
        };

        const result = await dispatchWebhookEvent(event, makeDispatchDeps(), "mercadopago");
        expect(result.status).toBe("processed");
        expect(result.message).toBe("Subscription activated");

        // PayPal subscription must be cancelled
        const cancelledPaypal = await SubscriptionModel.findById(paypalSub._id).lean();
        expect(cancelledPaypal!.status).toBe("cancelled");

        // MP subscription must be active
        const activatedMp = await SubscriptionModel.findById(mpSub._id).lean();
        expect(activatedMp!.status).toBe("active");
    });

    it("race guard — newly activated MP sub is NOT re-cancelled by the sweep", async () => {
        // This test verifies the `_id: { $ne: resolved.subscription._id }` guard:
        // the cancel sweep must exclude the newly activated subscription itself,
        // otherwise dispatchSubscriptionActivated would cancel the sub it just activated.
        await ensureTenant();
        const { paypalSub, userTenantId, merchantAccountId } = await seedActivePayPalSubscription();
        const { mpSub } = await seedPendingMpSubscription(userTenantId, merchantAccountId);

        const event: CanonicalPaymentEvent = {
            type: "subscription.activated",
            tenantId: SYSTEM_TENANT_ID,
            providerEventId: MP_PREAPPROVAL_ID,
            providerSubscriptionId: MP_PREAPPROVAL_ID,
            subscriptionId: mpSub._id.toString(),
            raw: {},
        };

        await dispatchWebhookEvent(event, makeDispatchDeps(), "mercadopago");

        // The new MP sub must be active — NOT cancelled by the sweep
        const activatedMp = await SubscriptionModel.findById(mpSub._id).lean();
        expect(activatedMp!.status).toBe("active");

        // Only the old PayPal sub is cancelled — exactly one subscription cancelled
        const allSubs = await SubscriptionModel.find({
            tenantId: SYSTEM_TENANT_ID_OBJ,
        }).lean();

        const cancelledSubs = allSubs.filter((s) => s.status === "cancelled");
        expect(cancelledSubs).toHaveLength(1);
        expect(cancelledSubs[0]!._id.toString()).toBe(paypalSub._id.toString());
    });

    it("activation sweep does not cancel a subscription belonging to a different owner", async () => {
        // The activation cancel-sweep is scoped by parent_id (the owner), not just tenantId,
        // so a subscription for a DIFFERENT owner in the same tenant must be left untouched.
        // This seeds an unrelated owner's (different parent_id) sub and asserts the sweep
        // triggered by activating the MP sub does not cancel it.
        await ensureTenant();
        const { userTenantId, merchantAccountId } = await seedActivePayPalSubscription();

        // Create a suspended PayPal sub instead of active
        const suspendedPlan = await PlanModel.create({
            tenantId: SYSTEM_TENANT_ID_OBJ,
            seqId: Math.floor(Math.random() * 100000),
            code: `paypal-susp-plan-${Date.now()}`,
            name: "Suspended PayPal Plan",
            price: 19.99,
            currency: "USD",
            interval: "month",
            intervalCount: 1,
            status: "active",
            ownerType: "tenant",
            targetType: "tenant",
            meta: {},
        });

        // Note: the unique partial index on Subscription is `{ status: "active" }`
        // so we can create a second sub for the same parent_id with a different status.
        const suspendedPaypalSub = await SubscriptionModel.create({
            tenantId: SYSTEM_TENANT_ID_OBJ,
            parentModel: "Tenant",
            ownerType: "tenant",
            parent_id: new mongoose.Types.ObjectId(), // different parent to avoid unique index conflict
            planId: suspendedPlan._id,
            planName: suspendedPlan.name,
            price: suspendedPlan.price,
            currency: "USD",
            interval: "month",
            intervalCount: 1,
            billingAccountCustomerId: new mongoose.Types.ObjectId(),
            billToDisplay: { name: "Suspended User", email: "suspended@test.com" },
            status: "suspended",
            meta: {},
        });

        const { mpSub } = await seedPendingMpSubscription(userTenantId, merchantAccountId);

        const event: CanonicalPaymentEvent = {
            type: "subscription.activated",
            tenantId: SYSTEM_TENANT_ID,
            providerEventId: MP_PREAPPROVAL_ID,
            providerSubscriptionId: MP_PREAPPROVAL_ID,
            subscriptionId: mpSub._id.toString(),
            raw: {},
        };

        await dispatchWebhookEvent(event, makeDispatchDeps(), "mercadopago");

        // MP sub is active
        const activatedMp = await SubscriptionModel.findById(mpSub._id).lean();
        expect(activatedMp!.status).toBe("active");

        // Suspended sub with a DIFFERENT parent_id is NOT touched (different owner)
        const stillSuspended = await SubscriptionModel.findById(suspendedPaypalSub._id).lean();
        expect(stillSuspended!.status).toBe("suspended");
    });
});

describe("billing period switch (integration)", () => {
    const auditLog = vi.fn(async (data: unknown) => data);

    // A yearly checkout opened while the workspace was free, approved after a
    // monthly plan became active: there is no billing for that switch.
    async function seedYearlyCheckout(interval: "month" | "year") {
        await ensureTenant();
        const { paypalSub, userTenantId, merchantAccountId } = await seedActivePayPalSubscription();
        const { mpSub } = await seedPendingMpSubscription(userTenantId, merchantAccountId);
        await SubscriptionModel.updateOne({ _id: mpSub._id }, { $set: { interval } });
        return { paypalSub, mpSub };
    }

    function dispatchApproval(mpSub: { _id: unknown }) {
        const event: CanonicalPaymentEvent = {
            type: "subscription.activated",
            tenantId: SYSTEM_TENANT_ID,
            providerEventId: MP_PREAPPROVAL_ID,
            providerSubscriptionId: MP_PREAPPROVAL_ID,
            subscriptionId: String(mpSub._id),
            raw: {},
        };
        const deps = {
            ...makeDispatchDeps(),
            // The integration models have no auditLogs collection.
            addItemToDb: ((args) =>
                args.category === "auditLogs" ? auditLog(args.data) : addItemToDb(args)) as typeof addItemToDb,
        };
        return dispatchWebhookEvent(event, deps, "mercadopago");
    }

    it("a late yearly approval ends that checkout and leaves the monthly plan active", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { paypalSub, mpSub } = await seedYearlyCheckout("year");

        const result = await dispatchApproval(mpSub);

        expect(result.status).toBe("ignored");
        expect((await SubscriptionModel.findById(paypalSub._id).lean())!.status).toBe("active");
        const refused = await SubscriptionModel.findById(mpSub._id).lean();
        expect(refused!.status).toBe("cancelled");
        // The cancel-superseded job stops the provider subscription.
        expect(refused!.meta).toMatchObject({
            pendingProviderCancel: { supersededBy: String(paypalSub._id), reason: "billing_period_switch_refused" },
        });
        // Kept past its 30-minute expiry: it holds the only provider id to cancel.
        const session = await CheckoutSessionModel.findOne({ targetId: mpSub._id }).lean();
        expect(session).toMatchObject({ status: "approved", providerSessionId: MP_PREAPPROVAL_ID, expiresAt: null });
        expect(auditLog).toHaveBeenCalledWith(
            expect.objectContaining({ action: "billing.subscription.period_switch_refused" }),
        );
    });

    it("a failed audit write leaves the checkout open, so the provider's retry records it", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { mpSub } = await seedYearlyCheckout("year");
        auditLog.mockRejectedValueOnce(new Error("db down"));

        await expect(dispatchApproval(mpSub)).rejects.toThrow("db down");

        expect((await SubscriptionModel.findById(mpSub._id).lean())!.status).toBe("payment_session_pending");
    });

    it("the same approval with an equal period still replaces the old plan", async () => {
        const { paypalSub, mpSub } = await seedYearlyCheckout("month");

        expect((await dispatchApproval(mpSub)).status).toBe("processed");

        expect((await SubscriptionModel.findById(paypalSub._id).lean())!.status).toBe("cancelled");
        expect((await SubscriptionModel.findById(mpSub._id).lean())!.status).toBe("active");
    });
});
