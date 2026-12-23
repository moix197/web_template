/**
 * The once-only migration that stores the provider's subscription id on
 * existing subscriptions, and the lists of those it could not recover, against
 * a real MongoDB.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type Types } from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { getMissingProviderIdQuery, getUnconfirmedProviderCancelQuery } from "@moix197/payments/server";
import { migrations } from "@/migrations";
import CheckoutSession from "@/data/models/CheckoutSession.model";
import Invoice from "@/data/models/Invoice.model";
import MerchantAccount from "@/data/models/MerchantAccounts.model";
import Subscription from "@/data/models/Subscription.model";
import Transaction from "@/data/models/Transactions.model";

const MIGRATION_ID = "2026-12-23-store-provider-subscription-ids";
const newId = () => new mongoose.Types.ObjectId();

let db: TestDbHandle;
let tenantId: Types.ObjectId;

// Straight to the collections: rows as an earlier release left them.
async function seedSubscription(overrides: Record<string, unknown> = {}) {
    const _id = newId();
    await Subscription.collection.insertOne({ _id, tenantId, parent_id: newId(), status: "active", price: 10, meta: {}, ...overrides });
    return _id;
}
async function seedSession(targetId: Types.ObjectId, overrides: Record<string, unknown> = {}) {
    await CheckoutSession.collection.insertOne({
        tenantId, kind: "recurring", targetModel: "Subscription", targetId, provider: "mercadopago",
        providerSessionId: "PRE-1", status: "pending", createdAt: new Date("2026-12-01"), updatedAt: new Date("2026-12-01"), ...overrides,
    });
}
async function seedPayPalCharge(subscriptionId: Types.ObjectId, agreementId: string, overrides: Record<string, unknown> = {}) {
    const invoiceId = newId();
    await Invoice.collection.insertOne({ _id: invoiceId, tenantId, seqId: String(invoiceId), kind: "recurring", subscriptionId, status: "paid" });
    await Transaction.collection.insertOne({
        tenantId, invoiceId, transactionId: String(invoiceId), provider: "paypal", createdAt: new Date("2026-11-01"),
        meta: { resource: { billing_agreement_id: agreementId } }, ...overrides,
    });
}
async function seedAccount(provider = "paypal") {
    const _id = newId();
    await MerchantAccount.collection.insertOne({ _id, tenantId, provider });
    return _id;
}

const migrate = () => migrations.find(({ id }) => id === MIGRATION_ID)!.up();
const stored = async (_id: Types.ObjectId) => (await Subscription.collection.findOne({ _id }))?.providerSubscription;
const listed = async (query: Record<string, unknown>) =>
    (await Subscription.find({ ...query, tenantId }).lean()).map(({ _id }) => String(_id));

beforeAll(async () => {
    db = await setupTestDb();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    tenantId = newId();
    vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
});

describe(MIGRATION_ID, () => {
    it("recovers the id from a remaining checkout session, the approved one first", async () => {
        const subscription = await seedSubscription();
        const account = newId();
        await seedSession(subscription, { status: "approved", providerSessionId: "PRE-OK", merchantAccountId: account });
        await seedSession(subscription, { providerSessionId: "PRE-NEWER", createdAt: new Date("2026-12-02") });

        await migrate();

        expect(await stored(subscription)).toEqual({
            provider: "mercadopago", id: "PRE-OK", merchantAccountId: account, authorizedAt: new Date("2026-12-01"),
        });
    });

    it("recovers a PayPal id from a recorded charge, with the tenant's PayPal account", async () => {
        const subscription = await seedSubscription();
        const account = await seedAccount();
        await seedAccount("mercadopago");
        await seedPayPalCharge(subscription, "I-PAID");

        await migrate();

        expect(await stored(subscription)).toEqual({
            provider: "paypal", id: "I-PAID", merchantAccountId: account, authorizedAt: new Date("2026-11-01"),
        });
    });

    it("never replaces a stored id, changes nothing else and is harmless twice", async () => {
        const kept = { provider: "paypal", id: "I-KEPT", merchantAccountId: null, authorizedAt: null };
        const has = await seedSubscription({ providerSubscription: kept });
        const lacks = await seedSubscription({ planName: "Pro" });
        for (const subscription of [has, lacks]) await seedPayPalCharge(subscription, "I-CHARGE");
        const before = await Subscription.collection.findOne({ _id: lacks });

        await migrate();
        const once = await Subscription.collection.find().sort({ _id: 1 }).toArray();
        await migrate();

        expect(await stored(has)).toEqual(kept);
        expect(await Subscription.collection.findOne({ _id: lacks })).toEqual({ ...before, providerSubscription: expect.any(Object) });
        expect(await Subscription.collection.find().sort({ _id: 1 }).toArray()).toEqual(once);
        expect(await Invoice.countDocuments()).toBe(2);
        expect(await Transaction.countDocuments()).toBe(2);
    });

    it("ignores records of another tenant and one-time checkouts", async () => {
        const foreign = await seedSubscription();
        await seedSession(foreign, { tenantId: newId() });
        await seedPayPalCharge(foreign, "I-FOREIGN", { tenantId: newId() });
        const prorated = await seedSubscription();
        await seedSession(prorated, { kind: "one_time" });

        await migrate();

        expect(await stored(foreign)).toBeUndefined();
        expect(await stored(prorated)).toBeUndefined();
    });
});

describe("operator lists", () => {
    const ref = { provider: "paypal", id: "I-1", merchantAccountId: null, authorizedAt: null };

    it("lists paid rows whose id is lost, not free, trial, scheduled or confirmed ones", async () => {
        const lost = await seedSubscription();
        const lostEnded = await seedSubscription({ status: "cancelled" });
        await seedSubscription({ price: 0, status: "expired" });
        await seedSubscription({ status: "expired", meta: { trial: { isTrial: true } } });
        await seedSubscription({ status: "scheduled" });
        await seedSubscription({ status: "payment_session_pending" });
        await seedSubscription({ status: "cancelled", paypalCancelledAt: new Date() });
        await seedSubscription({ status: "cancelled", providerSubscription: ref });

        expect((await listed(getMissingProviderIdQuery(String(tenantId)))).sort()).toEqual([String(lost), String(lostEnded)].sort());
    });

    it("lists ended, authorized or billed rows whose provider cancellation nobody confirmed", async () => {
        const unconfirmed = await seedSubscription({ status: "expired", lastBilledAt: new Date(), providerSubscription: ref });
        const authorizedOnly = await seedSubscription({ status: "cancelled", providerSubscription: { ...ref, authorizedAt: new Date() } });
        await seedSubscription({ status: "expired", providerSubscription: ref });
        await seedSubscription({ status: "expired", lastBilledAt: new Date(), providerSubscription: ref, paypalCancelledAt: new Date() });
        await seedSubscription({ status: "active", lastBilledAt: new Date(), providerSubscription: ref });

        expect((await listed(getUnconfirmedProviderCancelQuery(String(tenantId)))).sort()).toEqual([String(unconfirmed), String(authorizedOnly)].sort());
    });
});
