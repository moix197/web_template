/**
 * The provider's subscription id must outlive the checkout record, which the
 * database removes 30 minutes after checkout opens. Real subscription route,
 * webhook dispatcher, lifecycle jobs and MongoDB; only the provider is faked.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type Types } from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { addItemToDb, deleteItemFromDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import {
    cancelProviderSubscription,
    cancelSupersededProviderSubscriptions,
    dispatchWebhookEvent,
    initializePaymentProvider,
    providerRegistry,
    type CanonicalPaymentEvent,
    type PaymentProvider,
} from "@moix197/payments/server";
import { activatePaidSubscriptions, cancelExpiredSubscriptions, cancelPayPalSubscriptionsBeforeExpiry } from "@moix197/payments/src/helpers/subscriptionLifecycle";
import { basicModels } from "@/data/models/models";
import AuditLog from "@/data/models/AuditLog.model";
import CheckoutSession from "@/data/models/CheckoutSession.model";
import Subscription from "@/data/models/Subscription.model";

const ctx = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/customApiHandler", async () => {
    const { apiHandler } = await import("@moix197/next-server/src/api/handlers/handler");
    return { customApiHandler: (handlers: Parameters<typeof apiHandler>[0]) => apiHandler(handlers) };
});
vi.mock("@moix197/next-server", async (original) => ({
    ...(await original<typeof import("@moix197/next-server")>()),
    getRequestContext: () => ctx.current,
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));

import { POST as subscribeRoute } from "@/app/api/payments/subscription/route";

type ProviderName = "paypal" | "mercadopago";
const CURRENCY = { paypal: "USD", mercadopago: "ARS" } as const;
const newId = () => new mongoose.Types.ObjectId();
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const cancelSubscription = vi.fn<PaymentProvider["cancelSubscription"]>();
const createSubscription = vi.fn();
const secureBroadcast = vi.fn();

let db: TestDbHandle;
let systemTenantId: Types.ObjectId;
let workspaceId: Types.ObjectId;
let accountId: Types.ObjectId;

const deps = () => ({
    getDataFromDb,
    addItemToDb,
    updateItemFromDb,
    deleteItemFromDb,
    secureBroadcast,
    initializePaymentProvider,
    sendEmails: vi.fn(),
    models: basicModels,
    systemTenantId: String(systemTenantId),
});

async function seedPlan(provider: ProviderName, price: number) {
    const _id = newId();
    await mongoose.connection.collection("plans").insertOne({
        _id,
        tenantId: systemTenantId,
        ownerType: "system",
        status: "active",
        code: `plan-${price}`,
        name: `Plan ${price}`,
        price,
        currency: CURRENCY[provider],
        interval: "month",
        intervalCount: 1,
        meta: {},
    });
    return _id;
}

/** Checkout through the real route; the provider answers with `providerId`. */
async function checkout(planId: Types.ObjectId, providerId: string) {
    createSubscription.mockResolvedValueOnce({ subscriptionId: providerId, approvalUrl: "https://provider.test/approve" });
    ctx.current = {
        body: { newPlanId: String(planId), merchantAccountId: String(accountId) },
        tenantId: String(workspaceId),
        userToken: { name: "Payer", email: "payer@example.com" },
    };
    const response = await subscribeRoute(new Request("http://localhost/api/payments/subscription", { method: "POST" }));
    const json: { err?: boolean; message?: string; data?: Record<string, unknown> } = await response.json();
    expect(json.err, json.message).toBeFalsy();
    const row = await Subscription.findOne({ planId }).lean();
    if (!row) throw new Error("no subscription row");
    return { id: String(row._id), json };
}

let eventSeq = 0;
function dispatch(provider: ProviderName, event: Partial<CanonicalPaymentEvent> & Pick<CanonicalPaymentEvent, "type">) {
    return dispatchWebhookEvent(
        { tenantId: String(systemTenantId), providerEventId: `evt-${++eventSeq}`, raw: {}, ...event },
        deps(),
        provider,
    );
}

const activate = (provider: ProviderName, providerId: string) =>
    dispatch(provider, { type: "subscription.activated", providerSubscriptionId: providerId });

/** What the database expiry does once `expiresAt` has passed, 31 minutes later. */
async function expireCheckoutRecords() {
    await CheckoutSession.collection.deleteMany({ expiresAt: { $lte: new Date(Date.now() + 31 * MINUTE) } });
    expect(await CheckoutSession.countDocuments()).toBe(0);
}

async function activeSubscription(provider: ProviderName, providerId = "SUB-1", price = 10) {
    const { id } = await checkout(await seedPlan(provider, price), providerId);
    expect((await activate(provider, providerId)).status).toBe("processed");
    await expireCheckoutRecords();
    return id;
}

beforeAll(async () => {
    db = await setupTestDb();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    cancelSubscription.mockResolvedValue(undefined);
    systemTenantId = newId();
    workspaceId = newId();
    accountId = newId();
    vi.stubEnv("SYSTEM_TENANT_ID", String(systemTenantId));
    vi.stubEnv("PAYMENTS_PUBLIC_BASE_URL", "https://app.example.com");
    vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", String(newId()));
    vi.spyOn(providerRegistry, "resolve").mockReturnValue(
        () =>
            ({
                createSubscriptionPlan: async () => ({ billingPlanId: "BP-1" }),
                createSubscription,
                cancelSubscription,
                getSubscriptionDetails: vi.fn(),
            }) as unknown as PaymentProvider,
    );
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe.each<ProviderName>(["paypal", "mercadopago"])("%s, after the checkout record expired", (provider) => {
    beforeEach(async () => {
        await mongoose.connection.collection("tenants").insertOne({ _id: workspaceId, name: "W", slug: "w", industry: "kiosk", status: "active" });
        await mongoose.connection.collection("merchantaccounts").insertOne({
            _id: accountId,
            tenantId: systemTenantId,
            provider,
            status: "connected",
            credentials: {},
        });
    });

    it("cancelling still stops the provider subscription", async () => {
        const id = await activeSubscription(provider);

        const result = await cancelProviderSubscription(
            { subscriptionId: id, systemTenantId: String(systemTenantId), models: basicModels },
            deps(),
        );

        expect(result).toMatchObject({ success: true, code: "cancelled" });
        expect(cancelSubscription).toHaveBeenCalledWith("SUB-1", expect.any(String));
    });

    it("replacing the plan still stops the old provider subscription", async () => {
        const oldId = await activeSubscription(provider);
        const { id: newSubId } = await checkout(await seedPlan(provider, 20), "SUB-2");
        await activate(provider, "SUB-2");
        await expireCheckoutRecords();
        // The upgrade activates once its proration is paid, here after the checkout record is gone.
        const amount = (await Subscription.findById(newSubId).lean())!.meta.proratedAmount;
        await dispatch(provider, {
            type: "subscription.payment_completed",
            captureId: "PRORATION-1",
            amount,
            currency: CURRENCY[provider],
            ...(provider === "paypal" ? { providerSubscriptionId: "SUB-2" } : { subscriptionId: newSubId, chargeKind: "proration" }),
        });
        expect((await Subscription.findById(newSubId).lean())!.status).toBe("active");

        const run = await cancelSupersededProviderSubscriptions(deps(), new Date(Date.now() + 5 * MINUTE));

        expect(run).toMatchObject({ processed: 1, failed: 0 });
        expect(cancelSubscription).toHaveBeenCalledTimes(1);
        expect(cancelSubscription).toHaveBeenCalledWith("SUB-1", expect.any(String));
        expect(await Subscription.findById(oldId).lean()).toMatchObject({
            status: "cancelled",
            paypalCancelledAt: expect.any(Date),
        });
    });

    it("the job that cancels before the period ends still reaches the provider", async () => {
        const id = await activeSubscription(provider);
        await Subscription.updateOne({ _id: id }, { $set: { cancelAt: new Date(Date.now() + DAY) } });

        expect(await cancelPayPalSubscriptionsBeforeExpiry(deps())).toMatchObject({ processed: 1, failed: 0 });
        expect(cancelSubscription).toHaveBeenCalledWith("SUB-1", expect.any(String));
    });

    it("a renewal charge still advances the subscription", async () => {
        const id = await activeSubscription(provider);
        const before = await Subscription.findById(id).lean();

        // PayPal names its own subscription id, MercadoPago our row id.
        const reference = provider === "paypal" ? { providerSubscriptionId: "SUB-1" } : { subscriptionId: id };
        const result = await dispatch(provider, {
            type: "subscription.payment_completed",
            captureId: "CHARGE-1",
            amount: 10,
            currency: CURRENCY[provider],
            ...reference,
        });

        expect(result).toMatchObject({ status: "processed", invoiceStatus: "paid" });
        const after = await Subscription.findById(id).lean();
        expect(after!.currentPeriodEnd!.getTime()).toBeGreaterThan(before!.currentPeriodEnd!.getTime());
    });

    it("a cancellation made at the provider is still matched", async () => {
        const id = await activeSubscription(provider);

        await dispatch(provider, { type: "subscription.cancelled", providerSubscriptionId: "SUB-1" });

        expect((await Subscription.findById(id).lean())!.cancelAt).toBeInstanceOf(Date);
        expect(await AuditLog.countDocuments()).toBe(0);
    });

    it("a failed cancellation before the period ends is retried after it ended", async () => {
        const id = await activeSubscription(provider);
        await Subscription.updateOne({ _id: id }, { $set: { cancelAt: new Date(Date.now() + DAY) } });
        cancelSubscription.mockRejectedValueOnce(new Error("provider down"));
        vi.spyOn(console, "error").mockImplementation(() => {});

        expect(await cancelPayPalSubscriptionsBeforeExpiry(deps())).toMatchObject({ failed: 1 });
        await Subscription.updateOne({ _id: id }, { $set: { status: "cancelled" } });
        const run = await cancelSupersededProviderSubscriptions(deps(), new Date(Date.now() + DAY));

        expect(run).toMatchObject({ processed: 1, failed: 0 });
        expect(cancelSubscription).toHaveBeenCalledTimes(2);
        expect((await Subscription.findById(id).lean())!.paypalCancelledAt).toBeInstanceOf(Date);
    });

    it("a lost id is a visible failure, never a silent success", async () => {
        const id = await activeSubscription(provider);
        await Subscription.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $unset: { providerSubscription: "" } });

        const result = await cancelProviderSubscription(
            { subscriptionId: id, systemTenantId: String(systemTenantId), models: basicModels },
            deps(),
        );

        expect(result).toMatchObject({ success: false, code: "provider_id_missing" });
        expect(cancelSubscription).not.toHaveBeenCalled();
    });

    it("a comp that runs out also stops the provider subscription", async () => {
        const id = await activeSubscription(provider);
        await Subscription.updateOne({ _id: id }, { $set: { "meta.compedBy": { until: new Date(Date.now() - DAY) } } });

        await cancelExpiredSubscriptions(deps());
        await cancelSupersededProviderSubscriptions(deps(), new Date(Date.now() + 5 * MINUTE));

        expect((await Subscription.findById(id).lean())!.status).toBe("cancelled");
        expect(cancelSubscription).toHaveBeenCalledWith("SUB-1", expect.any(String));
    });

    it.each([
        ["a payment", { "meta.compedBy": null }],
        ["a new comp", { "meta.compedBy": { until: new Date(Date.now() + 30 * DAY) } }],
    ])("%s that lands while the expiry job runs keeps the plan", async (_label, change) => {
        const id = await activeSubscription(provider);
        await Subscription.updateOne({ _id: id }, { $set: { "meta.compedBy": { until: new Date(Date.now() - DAY) } } });
        const racing: typeof updateItemFromDb = async (options) => {
            await Subscription.updateOne({ _id: id }, { $set: change });
            return updateItemFromDb(options);
        };

        expect(await cancelExpiredSubscriptions({ ...deps(), updateItemFromDb: racing })).toMatchObject({ processed: 0, failed: 0 });

        const after = await Subscription.findById(id).lean();
        expect(after!.status).toBe("active");
        expect(after!.meta.pendingProviderCancel).toBeUndefined();
    });

    it("a plan whose cancellation date passed still ends", async () => {
        const id = await activeSubscription(provider);
        await Subscription.updateOne({ _id: id }, { $set: { cancelAt: new Date(Date.now() - DAY) } });
        expect(await cancelExpiredSubscriptions(deps())).toMatchObject({ processed: 1, failed: 0 });
        expect((await Subscription.findById(id).lean())!.status).toBe("cancelled");
    });

    it("an older checkout charged before its approval arrives is ended and cancelled at the provider", async () => {
        const { id: olderId } = await checkout(await seedPlan(provider, 10), "SUB-1");
        await Subscription.collection.insertOne({
            tenantId: systemTenantId, parent_id: workspaceId, parentModel: "Tenant", status: "active", price: 20,
            interval: "month", intervalCount: 1, meta: {}, createdAt: new Date(Date.now() + MINUTE),
        });
        vi.spyOn(console, "error").mockImplementation(() => {});
        await dispatch(provider, {
            type: "subscription.payment_completed", captureId: "EARLY-1", amount: 10, currency: CURRENCY[provider],
            ...(provider === "paypal" ? { providerSubscriptionId: "SUB-1" } : { subscriptionId: olderId }),
        });
        expect((await Subscription.findById(olderId).lean())!.status).toBe("pending_activation");
        expect((await activate(provider, "SUB-1")).status).toBe("ignored");

        await activatePaidSubscriptions(deps());
        await cancelSupersededProviderSubscriptions(deps(), new Date(Date.now() + 5 * MINUTE));

        const row = await Subscription.findById(olderId).lean();
        expect(row).toMatchObject({ status: "cancelled", paypalCancelledAt: expect.any(Date), providerSubscription: { authorizedAt: expect.any(Date) } });
        expect(cancelSubscription).toHaveBeenCalledTimes(1);
        expect(cancelSubscription).toHaveBeenCalledWith("SUB-1", expect.any(String));
        expect(await AuditLog.countDocuments({ action: "billing.subscription.paid_activation_refused" })).toBe(1);
    });

    it("a checkout approved after its row was cancelled is cancelled at the provider again", async () => {
        const { id } = await checkout(await seedPlan(provider, 10), "SUB-1");
        await Subscription.updateOne({ _id: id }, { $set: { status: "cancelled", paypalCancelledAt: new Date() } });

        await activate(provider, "SUB-1");
        await cancelSupersededProviderSubscriptions(deps(), new Date(Date.now() + 5 * MINUTE));

        expect((await Subscription.findById(id).lean())!.status).toBe("cancelled");
        expect(cancelSubscription).toHaveBeenCalledWith("SUB-1", expect.any(String));
    });

    it("an older checkout approved after a newer plan became active is cancelled at the provider", async () => {
        const { id: olderId } = await checkout(await seedPlan(provider, 10), "SUB-1");
        await Subscription.collection.insertOne({
            tenantId: systemTenantId, parent_id: workspaceId, parentModel: "Tenant", status: "active", price: 20,
            interval: "month", intervalCount: 1, meta: {}, createdAt: new Date(Date.now() + MINUTE),
        });

        expect((await activate(provider, "SUB-1")).status).toBe("ignored");
        await cancelSupersededProviderSubscriptions(deps(), new Date(Date.now() + 5 * MINUTE));

        expect((await Subscription.findById(olderId).lean())!.status).toBe("cancelled");
        expect(cancelSubscription).toHaveBeenCalledWith("SUB-1", expect.any(String));
    });

    // PayPal's messages never name our row, MercadoPago's do.
    it.runIf(provider === "mercadopago")("an existing row gets its id from the provider's next message naming our row", async () => {
        const id = await activeSubscription(provider);
        await Subscription.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $unset: { providerSubscription: "" } });

        await dispatch(provider, { type: "subscription.activated", providerSubscriptionId: "SUB-1", subscriptionId: id });

        expect((await Subscription.findById(id).lean())!.providerSubscription).toMatchObject({ provider, id: "SUB-1" });
    });
});

describe("what a subscription included when it was bought", () => {
    it("stays with it when the plan changes, also after a renewal", async () => {
        await mongoose.connection.collection("tenants").insertOne({ _id: workspaceId, name: "W", slug: "w", industry: "kiosk", status: "active" });
        await mongoose.connection.collection("merchantaccounts").insertOne({ _id: accountId, tenantId: systemTenantId, provider: "paypal", status: "connected", credentials: {} });
        const planId = await seedPlan("paypal", 10);
        const change = (values: Record<string, unknown>) => mongoose.connection.collection("plans").updateOne({ _id: planId }, { $set: values });
        await change({ features: [{ description: "Five seats", isActive: true }], limits: { seats: 5 }, notes: "Costs us 4" });
        const { id } = await checkout(planId, "SUB-1");
        await change({ features: [], limits: { seats: 1 } });
        await activate("paypal", "SUB-1");
        for (const saleId of ["SALE-1", "SALE-2"]) {
            await dispatch("paypal", {
                type: "subscription.payment_completed", providerSubscriptionId: "SUB-1", captureId: saleId, amount: 10, currency: "USD",
            });
        }
        const row = await Subscription.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });
        expect(row?.status).toBe("active");
        expect(row?.planContents).toEqual({
            features: [{ description: "Five seats", isActive: true }], limits: { seats: 5 }, interval: "month", intervalCount: 1, savedAt: expect.any(Date),
        });
    });
});
