/**
 * Provider cancellation of superseded subscriptions (finding C): the
 * cancel-superseded job retries every flagged row until the provider
 * confirms; the duplicate-active cleanup flags its losers too; the scheduled
 * paid plan awaiting checkout is expired by a new checkout; a proration is
 * accepted once only and PayPal's proration (charged by the approved
 * subscription itself) may activate.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    cancelSupersededProviderSubscriptions,
    PROVIDER_CANCEL_ALERT_ATTEMPTS,
    providerCancelRetryDelayMs,
} from "../helpers/supersededSubscriptions";
import { cleanupDuplicateActiveSubscriptions } from "../helpers/subscriptionLifecycle";
import { expireAwaitingCheckoutSubscriptions } from "../helpers/paymentRequiredLapse";
import { hasVerifiedPlatformPayment } from "../helpers/platformPaymentVerification";
import { createRecurringInvoiceAndTransaction } from "../helpers/webhook";
import type { SubscriptionDoc, UpdateItemFromDb } from "../documents";
import { createMemoryDb, type MemoryTables, type Row } from "./memoryDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const OLD = "0000000000000000000000b0";
const NEW = "0000000000000000000000b1";
const MERCHANT = "0000000000000000000000d0";
const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

function makeSub(overrides: Row = {}): Row {
    return {
        _id: OLD, tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT, billingAccountCustomerId: TENANT,
        planId: "0000000000000000000000e1", planName: "Basic", price: 10, currency: "USD", interval: "month", intervalCount: 1,
        billToDisplay: { name: "Owner", email: "o@acme.test" }, status: "cancelled", paypalCancelledAt: null,
        meta: { pendingProviderCancel: { since: daysFromNow(-1), supersededBy: NEW, reason: "replaced_by_activation", attempts: 0 } },
        ...overrides,
    };
}

function setup(tables: MemoryTables, cancelSubscription = vi.fn().mockResolvedValue(undefined)) {
    const db = createMemoryDb({
        checkoutSessions: [{ _id: "0000000000000000000000c0", tenantId: SYSTEM, targetModel: "Subscription", targetId: OLD, provider: "paypal", providerSessionId: "I-OLD", merchantAccountId: MERCHANT, status: "approved" }],
        merchantAccounts: [{ _id: MERCHANT, tenantId: SYSTEM, provider: "paypal" }],
        ...tables,
    });
    const provider = { cancelSubscription, getSubscriptionDetails: vi.fn().mockResolvedValue({ status: "ACTIVE" }) };
    const deps = {
        getDataFromDb: db.getDataFromDb,
        updateItemFromDb: db.updateItemFromDb,
        addItemToDb: db.addItemToDb,
        initializePaymentProvider: vi.fn().mockReturnValue(provider),
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        sendEmails: vi.fn(),
        models: {},
        systemTenantId: SYSTEM,
    };
    return { db, deps, provider };
}

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("cancelSupersededProviderSubscriptions (cancel-superseded job)", () => {
    it("cancels at the provider, then clears the flag and records paypalCancelledAt", async () => {
        const { db, deps, provider } = setup({ subscriptions: [makeSub()] });

        const result = await cancelSupersededProviderSubscriptions(deps);

        expect(provider.cancelSubscription).toHaveBeenCalledWith("I-OLD", expect.any(String));
        expect(result).toEqual(expect.objectContaining({ processed: 1, failed: 0 }));
        const sub = db.find("subscriptions", OLD)!;
        expect(sub.paypalCancelledAt).toBeInstanceOf(Date);
        expect(sub.meta).toEqual(expect.objectContaining({ providerCancel: expect.objectContaining({ code: "cancelled" }) }));
        expect(sub.meta).not.toHaveProperty("pendingProviderCancel");

        // Idempotent: nothing flagged any more, no second provider call.
        await cancelSupersededProviderSubscriptions(deps);
        expect(provider.cancelSubscription).toHaveBeenCalledTimes(1);
    });

    it("a provider failure keeps the flag, counts the attempt and retries once the backoff has passed", async () => {
        const cancel = vi.fn().mockRejectedValueOnce(new Error("PayPal 503")).mockResolvedValueOnce(undefined);
        const { db, deps } = setup({ subscriptions: [makeSub()] }, cancel);

        const first = await cancelSupersededProviderSubscriptions(deps);
        const flagged = db.find("subscriptions", OLD)!;
        expect(first.failed).toBe(1);
        expect(flagged.meta).toEqual(expect.objectContaining({ pendingProviderCancel: expect.objectContaining({ attempts: 1, lastError: "PayPal 503" }) }));
        expect(flagged.paypalCancelledAt).toBeNull();

        // Next tick, still inside the 15 min backoff: skipped, no provider call.
        const soon = await cancelSupersededProviderSubscriptions(deps, new Date(Date.now() + 60 * 1000));
        expect(soon).toEqual(expect.objectContaining({ processed: 0, failed: 0, skipped: 1 }));
        expect(cancel).toHaveBeenCalledTimes(1);

        const later = await cancelSupersededProviderSubscriptions(deps, new Date(Date.now() + providerCancelRetryDelayMs(1) + 1000));
        expect(later.processed).toBe(1);
        expect(cancel).toHaveBeenCalledTimes(2);
    });

    it("leaves a row flagged under 2 minutes ago alone (its activation may still be undone)", async () => {
        const fresh = makeSub({ meta: { pendingProviderCancel: { since: new Date(Date.now() - 30 * 1000), supersededBy: NEW, reason: "replaced_by_activation", attempts: 0 } } });
        const { deps, provider } = setup({ subscriptions: [fresh] });
        const result = await cancelSupersededProviderSubscriptions(deps);
        expect(provider.cancelSubscription).not.toHaveBeenCalled();
        expect(result).toEqual(expect.objectContaining({ processed: 0, skipped: 1 }));

        const later = await cancelSupersededProviderSubscriptions(deps, new Date(Date.now() + 3 * 60 * 1000));
        expect(provider.cancelSubscription).toHaveBeenCalledTimes(1);
        expect(later.processed).toBe(1);
    });

    it("the backoff grows with each failure and is capped at 24 h", () => {
        const minutes = [1, 2, 3, 4, 12].map((n) => providerCancelRetryDelayMs(n) / 60000);
        expect(minutes).toEqual([15, 30, 60, 120, 24 * 60]);
        expect(providerCancelRetryDelayMs(0)).toBe(0);
    });

    it("alerts after repeated failures", async () => {
        const cancel = vi.fn().mockRejectedValue(new Error("down"));
        const sub = makeSub({ meta: { pendingProviderCancel: { since: daysFromNow(-1), supersededBy: NEW, reason: "x", attempts: PROVIDER_CANCEL_ALERT_ATTEMPTS - 1 } } });
        const { deps } = setup({ subscriptions: [sub] }, cancel);

        await cancelSupersededProviderSubscriptions(deps);

        expect(console.error).toHaveBeenCalledWith(expect.stringContaining("ALERT"), expect.any(Object));
    });

    it("a lost provider id stays flagged, alerts at once and is audited once", async () => {
        const { db, deps, provider } = setup({ subscriptions: [makeSub()], checkoutSessions: [] });

        const first = await cancelSupersededProviderSubscriptions(deps);
        await cancelSupersededProviderSubscriptions(deps, new Date(Date.now() + DAY));

        expect(first).toMatchObject({ processed: 0, failed: 1 });
        expect(provider.cancelSubscription).not.toHaveBeenCalled();
        expect(db.find("subscriptions", OLD)!.meta).toMatchObject({
            pendingProviderCancel: { attempts: 2, lastError: expect.stringContaining("provider subscription id is not stored") },
        });
        expect(db.find("subscriptions", OLD)!.paypalCancelledAt).toBeNull();
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining("ALERT"), expect.any(Object));
        expect(db.tables.auditLogs).toEqual([
            expect.objectContaining({ action: "billing.subscription.provider_id_missing", targetId: OLD, targetTenantId: TENANT }),
        ]);
    });

    it("a row an earlier release gave up on is cancelled once its id is recovered", async () => {
        const givenUp = makeSub({ meta: { providerCancel: { at: daysFromNow(-9), code: "no_provider_subscription" } } });
        const { db, deps, provider } = setup({ subscriptions: [givenUp], checkoutSessions: [] });
        await cancelSupersededProviderSubscriptions(deps);
        expect(provider.cancelSubscription).not.toHaveBeenCalled();

        db.find("subscriptions", OLD)!.providerSubscription = { provider: "paypal", id: "I-BACK", merchantAccountId: MERCHANT };
        await cancelSupersededProviderSubscriptions(deps);
        await cancelSupersededProviderSubscriptions(deps);

        expect(provider.cancelSubscription).toHaveBeenCalledTimes(1);
        expect(provider.cancelSubscription).toHaveBeenCalledWith("I-BACK", expect.any(String));
        expect(db.find("subscriptions", OLD)!.paypalCancelledAt).toBeInstanceOf(Date);
    });

    it.each([
        ["authorized", { authorizedAt: new Date() }, "failed"],
        ["never authorized", {}, "processed"],
    ] as const)("'not found' for an %s subscription counts as %s-only", async (_label, ref, outcome) => {
        const cancel = vi.fn().mockRejectedValue(new Error("404 RESOURCE_NOT_FOUND"));
        const sub = makeSub({ providerSubscription: { provider: "paypal", id: "I-X", merchantAccountId: MERCHANT, ...ref } });
        const { deps } = setup({ subscriptions: [sub] }, cancel);
        expect((await cancelSupersededProviderSubscriptions(deps))[outcome]).toBe(1);
    });

    it.each([
        ["ACTIVE", "failed"],
        ["CANCELLED", "processed"],
        ["APPROVAL_PENDING", "processed"],
    ] as const)("an 'invalid status' answer trusts the real status: %s", async (status, outcome) => {
        const cancel = vi.fn().mockRejectedValue(new Error("422 SUBSCRIPTION_STATUS_INVALID"));
        const { deps, provider } = setup({ subscriptions: [makeSub()] }, cancel);
        provider.getSubscriptionDetails.mockResolvedValue({ status });
        expect((await cancelSupersededProviderSubscriptions(deps))[outcome]).toBe(1);
    });

    it("a suspended plan is ended and cancelled once another plan is active, else left alone", async () => {
        const suspended = makeSub({ status: "suspended", meta: {} });
        const { db, deps, provider } = setup({ subscriptions: [suspended] });
        await cancelSupersededProviderSubscriptions(deps);
        expect(db.find("subscriptions", OLD)!.status).toBe("suspended");

        await db.addItemToDb({ category: "subscriptions", data: makeSub({ _id: NEW, status: "active", meta: {} }), models: {} });
        await cancelSupersededProviderSubscriptions(deps);
        expect(db.find("subscriptions", OLD)).toMatchObject({ status: "cancelled", meta: { pendingProviderCancel: { reason: "replaced_while_suspended" } } });
        await cancelSupersededProviderSubscriptions(deps, new Date(Date.now() + 3 * 60 * 1000));
        expect(provider.cancelSubscription).toHaveBeenCalledTimes(1);
        expect(provider.cancelSubscription).toHaveBeenCalledWith("I-OLD", expect.any(String));
    });

    it("a suspended plan that can't be ended doesn't stop the other cancellations", async () => {
        const suspended = makeSub({ _id: "0000000000000000000000b2", status: "suspended", meta: {} });
        const { deps, provider } = setup({ subscriptions: [suspended, makeSub(), makeSub({ _id: NEW, status: "active", meta: {} })] });
        const updateItemFromDb: UpdateItemFromDb = (options) =>
            options.id === suspended._id ? Promise.reject(new Error("db down")) : deps.updateItemFromDb(options);

        const result = await cancelSupersededProviderSubscriptions({ ...deps, updateItemFromDb });

        expect(result).toMatchObject({ processed: 1, failed: 1, errors: [{ subscriptionId: suspended._id, error: "db down" }] });
        expect(provider.cancelSubscription).toHaveBeenCalledWith("I-OLD", expect.any(String));
    });

    it("a free subscription never had one: cleared without a provider call", async () => {
        const { db, deps, provider } = setup({ subscriptions: [makeSub({ price: 0 })], checkoutSessions: [] });

        await cancelSupersededProviderSubscriptions(deps);

        expect(provider.cancelSubscription).not.toHaveBeenCalled();
        expect(db.find("subscriptions", OLD)!.meta).not.toHaveProperty("pendingProviderCancel");
        expect(db.tables.auditLogs).toEqual([
            expect.objectContaining({
                action: "billing.subscription.provider_cancel_skipped",
                targetId: OLD,
                targetTenantId: TENANT,
                actorRole: "system",
            }),
        ]);
    });
});

describe("cleanupDuplicateActiveSubscriptions", () => {
    it("ends the older duplicate and flags it for provider cancellation", async () => {
        const { db, deps } = setup({
            subscriptions: [
                makeSub({ status: "active", meta: {}, createdAt: daysFromNow(-30) }),
                makeSub({ _id: NEW, status: "active", meta: {}, createdAt: daysFromNow(-1) }),
            ],
            tenants: [{ _id: TENANT, status: "active" }],
        });

        await cleanupDuplicateActiveSubscriptions(deps);

        const old = db.find("subscriptions", OLD)!;
        expect(old.status).toBe("cancelled");
        expect(old.meta).toEqual(expect.objectContaining({ pendingProviderCancel: expect.objectContaining({ supersededBy: NEW, reason: "duplicate_active" }) }));
        expect(db.find("subscriptions", NEW)!.status).toBe("active");
    });
});

describe("expireAwaitingCheckoutSubscriptions", () => {
    it("expires only the scheduled plan awaiting checkout, never an in-flight checkout row", async () => {
        const { db, deps } = setup({
            subscriptions: [
                makeSub({ status: "payment_session_pending", meta: { awaitingCheckout: { reason: "scheduled_downgrade" } } }),
                makeSub({ _id: NEW, status: "payment_session_pending", meta: {} }),
            ],
        });

        const expired = await expireAwaitingCheckoutSubscriptions({ systemTenantId: SYSTEM, parentId: TENANT, models: {} }, deps);

        expect(expired).toBe(1);
        expect(db.find("subscriptions", OLD)!.status).toBe("expired");
        expect(db.find("subscriptions", NEW)!.status).toBe("payment_session_pending");
    });
});

describe("proration rules", () => {
    const upgrade = () =>
        makeSub({ _id: NEW, status: "pending_activation", price: 20, currentPeriodEnd: daysFromNow(10), meta: { proratedAmount: 7.5 } });

    it("a second proration-sized charge is not accepted (proration is paid once)", async () => {
        const { db, deps } = setup({ subscriptions: [upgrade()] });
        const sub = db.find("subscriptions", NEW)! as unknown as SubscriptionDoc;
        const charge = (saleId: string) =>
            createRecurringInvoiceAndTransaction(
                { subscription: sub, saleId, amount: 7.5, currency: "USD", tenantId: SYSTEM, provider: "paypal", meta: {}, models: {} },
                deps,
            );

        expect((await charge("SALE-P1")).invoice!.status).toBe("paid");
        expect((await charge("SALE-P2")).invoice!.status).toBe("pending");
    });

    it("a PayPal proration (first cycle of the approved PayPal subscription) can activate", async () => {
        const { db, deps } = setup({ subscriptions: [upgrade()], checkoutSessions: [] });
        const sub = db.find("subscriptions", NEW)! as unknown as SubscriptionDoc;
        await createRecurringInvoiceAndTransaction(
            { subscription: sub, saleId: "SALE-P1", amount: 7.5, currency: "USD", tenantId: SYSTEM, provider: "paypal", meta: {}, models: {} },
            deps,
        );

        expect(await hasVerifiedPlatformPayment({ subscription: sub, systemTenantId: SYSTEM, getDataFromDb: db.getDataFromDb, models: {} })).toBe(true);
    });
});
