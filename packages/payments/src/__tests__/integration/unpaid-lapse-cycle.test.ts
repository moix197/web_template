/**
 * Real-Mongo regression: reactivation used to write `meta.unpaidLapse: null`,
 * and the next lapse's nested `$set meta.unpaidLapse.at` then failed with
 * "Cannot create field 'at' in element {unpaidLapse: null}" on every run.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { sweepUnpaidActiveSubscriptions } from "../../helpers/unpaidActiveSweep";
import { dispatchWebhookEvent } from "../../helpers/webhookDispatcher";
import { useIntegrationDb } from "./setup";
import { paymentModels, CheckoutSessionModel, InvoiceModel, SubscriptionModel, TenantModel } from "./models";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));

useIntegrationDb();

const SYSTEM = new mongoose.Types.ObjectId();
const TENANT = new mongoose.Types.ObjectId();
const FREE_PLAN = new mongoose.Types.ObjectId();
const DAY = 24 * 60 * 60 * 1000;

const deps = () => ({
    getDataFromDb,
    updateItemFromDb,
    secureBroadcast: vi.fn().mockResolvedValue(undefined),
    sendEmails: vi.fn().mockResolvedValue(undefined),
    models: paymentModels,
    systemTenantId: SYSTEM.toString(),
});

async function seed(meta: Record<string, unknown>) {
    await TenantModel.create({ _id: TENANT, name: "Acme", slug: `acme-${TENANT.toString().slice(-6)}`, industry: "weddings", plan: "pro", status: "active" });
    const sub = await SubscriptionModel.create({
        tenantId: SYSTEM, parentModel: "Tenant", ownerType: "tenant", parent_id: TENANT, planId: new mongoose.Types.ObjectId(),
        planName: "Pro", price: 20, currency: "USD", interval: "month", intervalCount: 1, billingAccountCustomerId: TENANT,
        billToDisplay: { name: "Owner", email: "owner@acme.test" }, status: "active",
        currentPeriodStart: new Date(Date.now() - 40 * DAY), currentPeriodEnd: new Date(Date.now() - 10 * DAY), meta,
    });
    await CheckoutSessionModel.create({
        tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: sub._id, provider: "paypal",
        merchantAccountId: new mongoose.Types.ObjectId(), amount: 20, currency: "USD", providerSessionId: "I-LAPSE",
        status: "approved", billToModel: "tenants", billToId: TENANT,
    });
    return sub._id;
}

beforeEach(() => {
    vi.stubEnv("SUBSCRIPTION_UNPAID_SWEEP", "enforce");
    vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", FREE_PLAN.toString());
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("unpaid lapse cycle on a real database", () => {
    it("lapse -> late payment -> lapse again", async () => {
        const subId = await seed({});

        expect(await sweepUnpaidActiveSubscriptions(deps())).toEqual(expect.objectContaining({ lapsed: 1, failed: 0 }));
        expect((await SubscriptionModel.findById(subId).lean())!.status).toBe("suspended");

        await dispatchWebhookEvent(
            { type: "subscription.payment_completed", tenantId: SYSTEM.toString(), providerEventId: "evt-late-1", providerSubscriptionId: "I-LAPSE", amount: 20, currency: "USD", captureId: "SALE-LATE-1", raw: {} },
            { ...deps(), addItemToDb },
            "paypal",
        );
        const reactivated = (await SubscriptionModel.findById(subId).lean())!;
        expect(reactivated.status).toBe("active");
        expect(reactivated.meta).not.toHaveProperty("unpaidLapse");

        // Time passes: the paid period (and its invoice) runs out unpaid as well.
        const past = new Date(Date.now() - 10 * DAY);
        await SubscriptionModel.updateOne({ _id: subId }, { $set: { currentPeriodEnd: past } });
        await InvoiceModel.updateMany({ subscriptionId: subId }, { $set: { periodEnd: past } });
        expect(await sweepUnpaidActiveSubscriptions(deps())).toEqual(expect.objectContaining({ lapsed: 1, failed: 0 }));
        const lapsed = (await SubscriptionModel.findById(subId).lean())!;
        expect(lapsed.status).toBe("suspended");
        expect(lapsed.meta.unpaidLapse).toEqual(expect.objectContaining({ graceDays: 3 }));
    });

    it("a row left with the legacy `meta.unpaidLapse: null` still lapses", async () => {
        const subId = await seed({ unpaidLapse: null, compedBy: null });
        expect(await sweepUnpaidActiveSubscriptions(deps())).toEqual(expect.objectContaining({ lapsed: 1, failed: 0 }));
        expect((await SubscriptionModel.findById(subId).lean())!.status).toBe("suspended");
    });
});
