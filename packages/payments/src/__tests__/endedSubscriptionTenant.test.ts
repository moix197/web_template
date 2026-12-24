/**
 * Product rule: when a tenant's platform subscription ends (cancelled at
 * period end, comp expired, suspended for a failed payment or a refund,
 * expired at the provider) the workspace goes read-only exactly like an
 * expired trial (tenant `paused`), unless another active paid platform
 * subscription remains. Failed payments get the unpaid sweep's grace
 * (`SUBSCRIPTION_UNPAID_GRACE_DAYS`) after the period end; the lapse email
 * is sent once per pause.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { dispatchWebhookEvent } from "../helpers/webhookDispatcher";
import { activateScheduledSubscriptions, cancelExpiredSubscriptions } from "../helpers/subscriptionLifecycle";
import { resolveTenantStatusForEndedSubscription, syncPendingTenantStatuses } from "../helpers/endedSubscriptionTenant";
import { cancelPlatformSubscription, compPlatformSubscription } from "../helpers/billingAdminActions";
import type { BillingOperator } from "../helpers/billingAdminCore";
import { assertTenantActive } from "@moix197/helpers/src/tenantGuard";
import type { CanonicalPaymentEvent } from "../interface";
import type { SubscriptionDoc } from "../documents";
import { createMemoryDb, matchesFilter, type MemoryTables, type Row } from "./memoryDb";
import { getSubscriptionsPendingPayPalCancellationQuery } from "../helpers/subscriptionQueries";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const OTHER_TENANT = "0000000000000000000000ab";
const FREE_PLAN = "0000000000000000000000e0";
const PAID_PLAN = "0000000000000000000000e1";
const SUB = "0000000000000000000000b1";
const NEXT = "0000000000000000000000b2";
const DAY = 24 * 60 * 60 * 1000;
const PRICE = 10;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

function makeSub(overrides: Row = {}): Row {
    return {
        _id: SUB, tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT, billingAccountCustomerId: TENANT,
        planId: PAID_PLAN, planName: "Pro", price: PRICE, currency: "USD", interval: "month", intervalCount: 1,
        billToDisplay: { name: "Owner", email: "owner@acme.test" }, status: "active",
        currentPeriodStart: daysFromNow(-40), currentPeriodEnd: daysFromNow(-10), createdAt: daysFromNow(-50), meta: {},
        ...overrides,
    };
}

function tables(subscriptions: Row[], tenantStatus = "active"): MemoryTables {
    return {
        tenants: [{ _id: TENANT, name: "Acme", slug: "acme", status: tenantStatus }],
        subscriptions,
        checkoutSessions: [{
            _id: "0000000000000000000000c1", tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: SUB,
            provider: "paypal", providerSessionId: "PROV-SUB", status: "approved",
        }],
    };
}

/** A verified paid invoice + PayPal transaction for the period ending at `periodEnd`. */
function paidThrough(t: MemoryTables, periodEnd: Date, { verified = true }: { verified?: boolean } = {}): MemoryTables {
    const invoiceId = "0000000000000000000000d0";
    const transactionId = "0000000000000000000000f0";
    return {
        ...t,
        invoices: [{
            _id: invoiceId, tenantId: SYSTEM, subscriptionId: SUB, payerCustomerId: TENANT, status: "paid", provider: "paypal",
            amountDue: PRICE, currency: "USD", periodStart: new Date(periodEnd.getTime() - 30 * DAY), periodEnd,
            transactions: verified ? [transactionId] : [],
        }],
        transactions: verified
            ? [{ _id: transactionId, tenantId: SYSTEM, invoiceId, provider: "paypal", transactionId: "CAP-PREV", status: "paid", amount: PRICE, currency: "USD" }]
            : [],
    };
}

function setup(t: MemoryTables) {
    const db = createMemoryDb(t);
    const sendEmails = vi.fn().mockResolvedValue(undefined);
    const webhook = {
        getDataFromDb: db.getDataFromDb,
        addItemToDb: db.addItemToDb,
        updateItemFromDb: db.updateItemFromDb,
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        models: {},
        sendEmails,
    };
    const lifecycle = { ...webhook, initializePaymentProvider: vi.fn(), systemTenantId: SYSTEM };
    let ids = 0;
    const billing = {
        ...lifecycle,
        addItemsWithTransaction: db.addItemsWithTransaction,
        generateId: () => (++ids).toString(16).padStart(24, "c"),
    };
    const tenantStatus = () => db.find("tenants", TENANT)!.status;
    return { db, sendEmails, webhook, lifecycle, billing, tenantStatus };
}

const OPERATOR: BillingOperator = {
    userId: "0000000000000000000000f8", userTenantId: "0000000000000000000000f9",
    systemRole: "owner", membershipRole: "owner", membershipTenantId: SYSTEM,
};
const REASON = "Goodwill extension, support ticket #42";
/** Nothing left at the provider (confirmed by the operator): operator cancel skips the provider. */
const manual = (t: MemoryTables): MemoryTables => ({
    ...t,
    checkoutSessions: [],
    subscriptions: (t.subscriptions ?? []).map((row) => ({ ...row, paypalCancelledAt: daysFromNow(-1) })),
});

/** The tenant's running free trial (default plan): `expireTrials` owns its tenant. */
const runningTrial = () => makeSub({
    _id: NEXT, planId: FREE_PLAN, price: 0, currentPeriodEnd: daysFromNow(20),
    meta: { trial: { isTrial: true, startDate: daysFromNow(-10), endDate: daysFromNow(20) } },
});

let seq = 0;
function event(overrides: Partial<CanonicalPaymentEvent> & Pick<CanonicalPaymentEvent, "type">): CanonicalPaymentEvent {
    seq += 1;
    return { tenantId: SYSTEM, providerEventId: `evt-${seq}`, raw: {}, occurredAt: new Date().toISOString(), ...overrides };
}
const failed = () => event({ type: "subscription.payment_failed", providerSubscriptionId: "PROV-SUB" });
const paid = (captureId: string) =>
    event({ type: "subscription.payment_completed", providerSubscriptionId: "PROV-SUB", amount: PRICE, currency: "USD", captureId });

beforeEach(() => {
    vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", FREE_PLAN);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

// ==================== the helper ====================

describe("resolveTenantStatusForEndedSubscription", () => {
    const ended = () => makeSub({ status: "cancelled" }) as unknown as SubscriptionDoc;

    it("no other active platform subscription: tenant paused, lapse email once, marker cleared", async () => {
        const { db, sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ status: "cancelled", meta: { pendingTenantSync: { notBefore: new Date() } } })]));
        await resolveTenantStatusForEndedSubscription(ended(), lifecycle);
        await resolveTenantStatusForEndedSubscription(ended(), lifecycle); // replay
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
        expect(sendEmails).toHaveBeenCalledWith(expect.objectContaining({ recipients: ["owner@acme.test"] }));
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
    });

    it("another active paid platform subscription keeps the tenant active", async () => {
        const { sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ status: "cancelled" }), makeSub({ _id: NEXT })]));
        await resolveTenantStatusForEndedSubscription(ended(), lifecycle);
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("a remaining active subscription on the default plan still leaves the workspace read-only", async () => {
        const { lifecycle, tenantStatus } = setup(tables([makeSub({ status: "cancelled" }), makeSub({ _id: NEXT, planId: FREE_PLAN })]));
        await resolveTenantStatusForEndedSubscription(ended(), lifecycle);
        expect(tenantStatus()).toBe("paused");
    });

    it("another tenant's active subscription does not count", async () => {
        const { lifecycle, tenantStatus } = setup(tables([makeSub({ status: "cancelled" }), makeSub({ _id: NEXT, parent_id: OTHER_TENANT })]));
        await resolveTenantStatusForEndedSubscription(ended(), lifecycle);
        expect(tenantStatus()).toBe("paused");
    });

    it("a tenant-owned (customer) subscription never changes the tenant status", async () => {
        const customerSub = makeSub({ tenantId: TENANT, parent_id: TENANT, status: "suspended" });
        const { db, sendEmails, lifecycle, tenantStatus } = setup(tables([customerSub]));
        expect(await resolveTenantStatusForEndedSubscription(customerSub as unknown as SubscriptionDoc, lifecycle)).toBeNull();
        expect(tenantStatus()).toBe("active");
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("an activation landing after the read is not undone: re-read, tenant unpaused, no email", async () => {
        const { db, sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ status: "cancelled" })]));
        let raced = false;
        const getDataFromDb = vi.fn(async (query: Parameters<typeof db.getDataFromDb>[0]) => {
            const rows = await db.getDataFromDb(query);
            if (!raced && query.category === "subscriptions" && (query.data as Row).status === "active") {
                raced = true;
                db.tables.subscriptions!.push(makeSub({ _id: NEXT })); // activated right after this read
            }
            return rows;
        }) as unknown as typeof db.getDataFromDb;
        await resolveTenantStatusForEndedSubscription(ended(), { ...lifecycle, getDataFromDb });
        expect(raced).toBe(true);
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("two concurrent runs send one email (tenant write is a compare-and-set)", async () => {
        const { sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ status: "cancelled" })]));
        await Promise.all([
            resolveTenantStatusForEndedSubscription(ended(), lifecycle),
            resolveTenantStatusForEndedSubscription(ended(), lifecycle),
        ]);
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });
});

// ==================== webhook: failed payment / provider suspension ====================

describe("failed payment", () => {
    it("past the unpaid grace: suspended and tenant paused at once; replays send no second email", async () => {
        const { db, sendEmails, webhook, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(-10) })]));
        const first = failed();
        await dispatchWebhookEvent(first, webhook, "paypal");
        await dispatchWebhookEvent(first, webhook, "paypal"); // same delivery again
        await dispatchWebhookEvent(failed(), webhook, "paypal"); // another failure
        await dispatchWebhookEvent(event({ type: "subscription.suspended", providerSubscriptionId: "PROV-SUB" }), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    it("within the grace: tenant stays active until the verified paid period end + grace, then cancel-expired pauses it", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { db, sendEmails, webhook, lifecycle, tenantStatus } = setup(paidThrough(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]), daysFromNow(-1)));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
        expect(tenantStatus()).toBe("active");
        const marker = (db.find("subscriptions", SUB)!.meta as Row).pendingTenantSync as Row;
        expect(marker).toEqual(expect.objectContaining({ reason: "payment_failed" }));
        expect((marker.notBefore as Date).getTime()).toBeGreaterThan(Date.now() + DAY); // -1 day + 3 days grace

        await cancelExpiredSubscriptions(lifecycle);
        expect(tenantStatus()).toBe("active");

        vi.setSystemTime(Date.now() + 3 * DAY);
        await cancelExpiredSubscriptions(lifecycle);
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
    });

    it("SUBSCRIPTION_UNPAID_GRACE_DAYS=0 pauses at once", async () => {
        vi.stubEnv("SUBSCRIPTION_UNPAID_GRACE_DAYS", "0");
        const { webhook, tenantStatus } = setup(paidThrough(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]), daysFromNow(-1)));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(tenantStatus()).toBe("paused");
    });

    it("a covering payment inside the grace reactivates; the due sync then leaves the tenant active", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { db, sendEmails, webhook, lifecycle, tenantStatus } = setup(paidThrough(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]), daysFromNow(-1)));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        await dispatchWebhookEvent(paid("CAP-1"), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        vi.setSystemTime(Date.now() + 4 * DAY);
        await cancelExpiredSubscriptions(lifecycle);
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("a paused tenant is unpaused by the covering payment that reactivates the subscription", async () => {
        const { db, webhook, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(-10) })]));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(tenantStatus()).toBe("paused");
        await dispatchWebhookEvent(paid("CAP-2"), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(tenantStatus()).toBe("active");
    });

    it("a run that died after the suspend write is finished by the next cancel-expired run", async () => {
        const crashed = makeSub({
            status: "suspended",
            meta: { pendingTenantSync: { at: daysFromNow(-1), reason: "payment_failed", notBefore: daysFromNow(-1) } },
        });
        const { db, sendEmails, webhook, lifecycle, tenantStatus } = setup(tables([crashed]));
        // The provider's redelivery only sees a suspended row (ignored).
        expect((await dispatchWebhookEvent(failed(), webhook, "paypal")).status).toBe("ignored");
        await cancelExpiredSubscriptions(lifecycle);
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
    });
});

describe("failed payment grace comes from the latest verified paid period", () => {
    it("no verified payment at all: paused at once", async () => {
        const { sendEmails, webhook, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    it("a currentPeriodEnd moved ahead without money gives no grace: the verified period ended long ago", async () => {
        const { webhook, tenantStatus } = setup(paidThrough(tables([makeSub({ currentPeriodEnd: daysFromNow(20) })]), daysFromNow(-10)));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(tenantStatus()).toBe("paused");
    });

    it("a paid invoice without a verified transaction gives no grace", async () => {
        const { webhook, tenantStatus } = setup(paidThrough(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]), daysFromNow(-1), { verified: false }));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(tenantStatus()).toBe("paused");
    });

    it("the latest of several verified periods counts", async () => {
        const t = paidThrough(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]), daysFromNow(-1));
        t.invoices!.push({ ...t.invoices![0], _id: "0000000000000000000000d9", periodEnd: daysFromNow(-31), transactions: ["0000000000000000000000f9"] });
        t.transactions!.push({ ...t.transactions![0], _id: "0000000000000000000000f9", invoiceId: "0000000000000000000000d9", transactionId: "CAP-OLD" });
        const { db, webhook, tenantStatus } = setup(t);
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(tenantStatus()).toBe("active");
        const marker = (db.find("subscriptions", SUB)!.meta as Row).pendingTenantSync as Row;
        expect((marker.notBefore as Date).getTime()).toBeGreaterThan(Date.now() + DAY);
    });
});

// ==================== webhook: refund / provider expiry ====================

describe("refund and provider expiry", () => {
    it("a refund that uncovers the period suspends and pauses the tenant at once (no grace)", async () => {
        const { db, sendEmails, webhook, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]));
        await dispatchWebhookEvent(paid("CAP-R"), webhook, "paypal");
        expect(tenantStatus()).toBe("active");
        await dispatchWebhookEvent(event({ type: "payment.refunded", captureId: "CAP-R" }), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    it("a refund that suspends a tenant-owned customer subscription never touches the tenant status", async () => {
        const customerSub = makeSub({ tenantId: TENANT, parent_id: TENANT, currentPeriodEnd: daysFromNow(-1) });
        const t = tables([customerSub]);
        t.invoices = [{ _id: "0000000000000000000000d1", tenantId: TENANT, subscriptionId: SUB, status: "paid", amountDue: PRICE, currency: "USD", periodEnd: daysFromNow(20) }];
        t.transactions = [{ _id: "0000000000000000000000f1", tenantId: TENANT, invoiceId: "0000000000000000000000d1", provider: "mercadopago", transactionId: "MP-PAY-1", status: "paid", amount: PRICE, currency: "USD" }];
        const { db, sendEmails, webhook, tenantStatus } = setup(t);
        const authority = { provider: "mercadopago", merchantAccountId: "0000000000000000000000a9", ownerTenantId: TENANT, canAffectTenant: async (id: string) => id === TENANT };
        const result = await dispatchWebhookEvent(event({ type: "payment.refunded", captureId: "MP-PAY-1" }), { ...webhook, authority }, "mercadopago");
        expect(result.status).toBe("processed");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("subscription.expired pauses the tenant; a redelivery sends nothing more", async () => {
        const { db, sendEmails, webhook, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(10) })]));
        await dispatchWebhookEvent(event({ type: "subscription.expired", providerSubscriptionId: "PROV-SUB" }), webhook, "paypal");
        await dispatchWebhookEvent(event({ type: "subscription.expired", providerSubscriptionId: "PROV-SUB" }), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("expired");
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    it("the expiry of a superseded subscription leaves the tenant on its new active plan", async () => {
        const { webhook, tenantStatus } = setup(tables([makeSub({ status: "cancelled" }), makeSub({ _id: NEXT })]));
        await dispatchWebhookEvent(event({ type: "subscription.expired", providerSubscriptionId: "PROV-SUB" }), webhook, "paypal");
        expect(tenantStatus()).toBe("active");
    });
});

// ==================== cron: cancel at period end / comp expiry ====================

describe("cancel-expired", () => {
    it("cancel at period end: cancelled, tenant paused, one email across repeated runs", async () => {
        const { db, sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ cancelAt: daysFromNow(-1), currentPeriodEnd: daysFromNow(-1) })]));
        await cancelExpiredSubscriptions(lifecycle);
        await cancelExpiredSubscriptions(lifecycle);
        expect(db.find("subscriptions", SUB)!.status).toBe("cancelled");
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    it("comp expiry: cancelled and tenant paused", async () => {
        const comped = makeSub({ cancelAt: null, currentPeriodEnd: daysFromNow(-1), meta: { compedBy: { until: daysFromNow(-1) } } });
        const { db, lifecycle, tenantStatus } = setup(tables([comped]));
        await cancelExpiredSubscriptions(lifecycle);
        expect(db.find("subscriptions", SUB)!.status).toBe("cancelled");
        expect(tenantStatus()).toBe("paused");
    });

    it("two concurrent runs: cancelled once, one email", async () => {
        const { sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ cancelAt: daysFromNow(-1) })]));
        const results = await Promise.all([cancelExpiredSubscriptions(lifecycle), cancelExpiredSubscriptions(lifecycle)]);
        expect(results.reduce((sum, r) => sum + r.processed, 0)).toBe(1);
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    // The unique index (one active platform subscription per tenant) means a
    // due free successor can only activate once cancel-expired ended the old row.
    const downgrade = (price: number) => makeSub({
        _id: NEXT, status: "scheduled", price, planId: "0000000000000000000000e2", scheduledActivationDate: daysFromNow(-1),
        createdAt: daysFromNow(-5),
    });

    it("activate-scheduled cannot activate the successor while the old row is active (unique index)", async () => {
        const { db, lifecycle } = setup(tables([makeSub({ cancelAt: daysFromNow(-1) }), downgrade(0)]));
        const result = await activateScheduledSubscriptions(lifecycle);
        expect(result.failed).toBe(1);
        expect(db.find("subscriptions", NEXT)!.status).toBe("scheduled");
    });

    it.each([
        ["without an end", {}],
        ["given by an operator until a later day", { cancelAt: null, meta: { compedBy: { until: daysFromNow(5) } } }],
        ["ending on a later day", { cancelAt: daysFromNow(5) }],
    ])("a due paid scheduled plan waits while the workspace has another plan %s", async (_label, active) => {
        const { db, sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub(active), downgrade(5)]));
        const result = await activateScheduledSubscriptions(lifecycle);
        expect(result).toEqual(expect.objectContaining({ processed: 0, failed: 0 }));
        expect(db.find("subscriptions", NEXT)!.status).toBe("scheduled");
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("a free plan of an operator that ran out hands over to the scheduled paid one", async () => {
        const comped = makeSub({ cancelAt: null, meta: { compedBy: { until: daysFromNow(-1) } } });
        const { db, sendEmails, lifecycle, tenantStatus } = setup(tables([comped, downgrade(5)]));
        await cancelExpiredSubscriptions(lifecycle);
        await activateScheduledSubscriptions(lifecycle);
        expect(db.find("subscriptions", NEXT)!.status).toBe("payment_session_pending");
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["cancel-expired first", true],
        ["activate-scheduled first", false],
    ])("a downgrade to a free scheduled plan (%s): never paused, no email, ends on the new plan", async (_label, cancelFirst) => {
        const { db, sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ cancelAt: daysFromNow(-1) }), downgrade(0)]));
        if (!cancelFirst) await activateScheduledSubscriptions(lifecycle); // E11000: retried next tick
        await cancelExpiredSubscriptions(lifecycle);
        expect(tenantStatus()).toBe("active"); // left to activate-scheduled
        expect(sendEmails).not.toHaveBeenCalled();
        await activateScheduledSubscriptions(lifecycle);
        await cancelExpiredSubscriptions(lifecycle); // finishes the deferred marker
        expect(db.find("subscriptions", NEXT)!.status).toBe("active");
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it.each([
        ["cancel-expired first", true],
        ["activate-scheduled first", false],
    ])("a downgrade to a paid scheduled plan (%s): paused once, exactly one email", async (_label, cancelFirst) => {
        const { db, sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ cancelAt: daysFromNow(-1) }), downgrade(5)]));
        if (cancelFirst) await cancelExpiredSubscriptions(lifecycle);
        await activateScheduledSubscriptions(lifecycle);
        await cancelExpiredSubscriptions(lifecycle);
        await cancelExpiredSubscriptions(lifecycle);
        expect(db.find("subscriptions", NEXT)!.status).toBe("payment_session_pending");
        expect(db.find("subscriptions", SUB)!.status).toBe("cancelled");
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });
});

// ==================== review round 1 ====================

describe("comp of an ended subscription", () => {
    it("cancel, then comp, then cancel-expired: the comp holds (tenant active, no email)", async () => {
        const { db, sendEmails, lifecycle, billing, tenantStatus } = setup(tables([makeSub({ cancelAt: daysFromNow(-1), currentPeriodEnd: daysFromNow(-1) })]));
        await cancelExpiredSubscriptions(lifecycle);
        expect(tenantStatus()).toBe("paused");
        sendEmails.mockClear();

        await compPlatformSubscription(
            { subscriptionId: SUB, expectedStatus: "cancelled", periodEnd: daysFromNow(30).toISOString(), reason: REASON },
            OPERATOR, billing,
        );
        expect(tenantStatus()).toBe("active");
        const comped = db.find("subscriptions", SUB)!;
        expect(comped).not.toHaveProperty("cancelAt");
        expect(comped).not.toHaveProperty("paypalCancelledAt");
        expect(comped.meta).not.toHaveProperty("pendingTenantSync");

        await cancelExpiredSubscriptions(lifecycle);
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("the comp still ends on its own at periodEnd", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { db, lifecycle, billing, tenantStatus } = setup(tables([makeSub({ status: "cancelled", cancelAt: daysFromNow(-1), paypalCancelledAt: daysFromNow(-1) })], "paused"));
        await compPlatformSubscription(
            { subscriptionId: SUB, expectedStatus: "cancelled", periodEnd: daysFromNow(5).toISOString(), reason: REASON },
            OPERATOR, billing,
        );
        vi.setSystemTime(Date.now() + 6 * DAY);
        await cancelExpiredSubscriptions(lifecycle);
        expect(db.find("subscriptions", SUB)!.status).toBe("cancelled");
        expect(tenantStatus()).toBe("paused");
    });
});

describe("only a row that granted access re-derives the tenant", () => {
    it("operator cancel of a pending row leaves a tenant on a running trial active, no email", async () => {
        const { sendEmails, billing, tenantStatus } = setup(manual(tables([makeSub({ status: "pending" }), runningTrial()])));
        await cancelPlatformSubscription({ subscriptionId: SUB, expectedStatus: "pending", reason: REASON }, OPERATOR, billing);
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it.each(["pending", "scheduled", "payment_session_pending"])(
        "operator cancel of a %s row with no other subscription does not pause the tenant",
        async (status) => {
            const { db, sendEmails, billing, lifecycle, tenantStatus } = setup(manual(tables([makeSub({ status })])));
            await cancelPlatformSubscription({ subscriptionId: SUB, expectedStatus: status, reason: REASON }, OPERATOR, billing);
            await cancelExpiredSubscriptions(lifecycle); // no marker left to finish either
            expect(db.find("subscriptions", SUB)!.status).toBe("cancelled");
            expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
            expect(tenantStatus()).toBe("active");
            expect(sendEmails).not.toHaveBeenCalled();
        },
    );

    it("subscription.expired on a never-activated row leaves a tenant on a running trial active", async () => {
        const { db, sendEmails, webhook, tenantStatus } = setup(tables([makeSub({ status: "payment_session_pending" }), runningTrial()]));
        await dispatchWebhookEvent(event({ type: "subscription.expired", providerSubscriptionId: "PROV-SUB" }), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("expired");
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("a redelivered subscription.expired (row already expired) does nothing to the tenant", async () => {
        const { sendEmails, webhook, tenantStatus } = setup(tables([makeSub({ status: "expired" })]));
        await dispatchWebhookEvent(event({ type: "subscription.expired", providerSubscriptionId: "PROV-SUB" }), webhook, "paypal");
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("the helper never pauses a tenant whose active subscription is a running trial", async () => {
        const { sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ status: "cancelled" }), runningTrial()]));
        await resolveTenantStatusForEndedSubscription(makeSub({ status: "cancelled" }) as unknown as SubscriptionDoc, lifecycle);
        expect(tenantStatus()).toBe("active");
        expect(sendEmails).not.toHaveBeenCalled();
    });
});

describe("every write that makes a row active drops meta.pendingTenantSync", () => {
    it("reactivation by a covering payment inside the grace", async () => {
        const { db, webhook } = setup(paidThrough(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]), daysFromNow(-1)));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.meta).toHaveProperty("pendingTenantSync");
        await dispatchWebhookEvent(paid("CAP-7"), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
    });

    it("activation of a never-activated row carrying a stale marker", async () => {
        const stale = { at: daysFromNow(-2), reason: "cancelled", notBefore: daysFromNow(5) };
        const t = tables([makeSub({ status: "payment_session_pending", currentPeriodEnd: daysFromNow(20), createdAt: daysFromNow(0), meta: { pendingTenantSync: stale } })], "paused");
        t.checkoutSessions![0]!.status = "pending";
        const { db, webhook, tenantStatus } = setup(t);
        await dispatchWebhookEvent(paid("CAP-8"), webhook, "paypal");
        await dispatchWebhookEvent(event({ type: "subscription.activated", providerSubscriptionId: "PROV-SUB" }), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
        expect(tenantStatus()).toBe("active");
    });
});

describe("a refund on a row already suspended inside its grace", () => {
    it("pauses the tenant at once, one email", async () => {
        const { db, sendEmails, webhook, lifecycle, tenantStatus } = setup(paidThrough(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]), daysFromNow(-1)));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(tenantStatus()).toBe("active"); // inside the grace

        const result = await dispatchWebhookEvent(event({ type: "payment.refunded", captureId: "CAP-PREV" }), webhook, "paypal");
        expect(result.status).toBe("processed");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
        expect(tenantStatus()).toBe("paused");
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("pendingTenantSync");
        await cancelExpiredSubscriptions(lifecycle);
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });
});

describe("the pending tenant sync scan", () => {
    const due = (id: string, parent: string) => makeSub({
        _id: id, parent_id: parent, status: "cancelled",
        meta: { pendingTenantSync: { at: daysFromNow(-1), reason: "cancelled", notBefore: daysFromNow(-1) } },
    });

    it("reads only due markers, in a bounded batch per run; the rest are finished by the next run", async () => {
        const t = tables([due(SUB, TENANT), due(NEXT, OTHER_TENANT), due("0000000000000000000000b3", "0000000000000000000000ac")]);
        t.subscriptions!.push(makeSub({
            _id: "0000000000000000000000b4", status: "suspended",
            meta: { pendingTenantSync: { at: new Date(), reason: "payment_failed", notBefore: daysFromNow(2) } },
        }));
        const { db, lifecycle } = setup(t);
        const pending = () => db.tables.subscriptions!.filter((row) => (row.meta as Row | undefined)?.pendingTenantSync).length;

        expect((await syncPendingTenantStatuses(lifecycle, new Date(), 2)).synced).toBe(2);
        expect(db.getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({
            // `$exists: true` matches the partial index's filter expression.
            data: expect.objectContaining({ "meta.pendingTenantSync.notBefore": { $exists: true, $lte: expect.any(Date) } }),
            sort: { "meta.pendingTenantSync.notBefore": 1 },
            limit: 2,
        }));
        expect(pending()).toBe(2); // one due left + the not-yet-due one
        expect((await syncPendingTenantStatuses(lifecycle, new Date(), 2)).synced).toBe(1);
        expect(pending()).toBe(1); // only the not-yet-due marker stays
    });

    it("finishes the oldest due markers first", async () => {
        const at = (id: string, parent: string, days: number) => makeSub({
            _id: id, parent_id: parent, status: "cancelled",
            meta: { pendingTenantSync: { at: daysFromNow(days), reason: "cancelled", notBefore: daysFromNow(days) } },
        });
        const t = tables([at(SUB, TENANT, -1), at(NEXT, OTHER_TENANT, -5), at("0000000000000000000000b3", "0000000000000000000000ac", -3)]);
        const { db, lifecycle } = setup(t);
        await syncPendingTenantStatuses(lifecycle, new Date(), 1);
        expect((db.find("subscriptions", NEXT)!.meta as Row)).not.toHaveProperty("pendingTenantSync");
        expect((db.find("subscriptions", SUB)!.meta as Row)).toHaveProperty("pendingTenantSync");
    });
});

describe("an inactive (owner-chosen) tenant cannot escape the billing freeze", () => {
    it("set inactive, then the subscription ends: tenant paused and writes are blocked", async () => {
        const { sendEmails, lifecycle, tenantStatus } = setup(tables([makeSub({ cancelAt: daysFromNow(-1) })], "inactive"));
        await cancelExpiredSubscriptions(lifecycle);
        expect(tenantStatus()).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
        expect(() => assertTenantActive({ _id: "u1", role: "owner", tenantId: { _id: TENANT, industry: "workshop", status: tenantStatus() as "paused" } })).toThrow(/currently frozen/);
    });

    it("an inactive tenant stays inactive when a payment reactivates its subscription", async () => {
        const { db, webhook, tenantStatus } = setup(paidThrough(tables([makeSub({ status: "suspended", currentPeriodEnd: daysFromNow(-1) })], "inactive"), daysFromNow(-1)));
        await dispatchWebhookEvent(paid("CAP-9"), webhook, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(tenantStatus()).toBe("inactive");
    });
});

describe("comp keeps a user's scheduled cancellation", () => {
    const comp = (billing: Parameters<typeof compPlatformSubscription>[2], periodEnd: Date, expectedStatus = "active") =>
        compPlatformSubscription({ subscriptionId: SUB, expectedStatus, periodEnd: periodEnd.toISOString(), reason: REASON }, OPERATOR, billing);

    it("active row with a future cancelAt not yet cancelled at the provider: cancelAt moves to the comp end", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { db, billing } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(5), cancelAt: daysFromNow(5), paypalCancelledAt: null })]));
        const compEnd = daysFromNow(30);
        await comp(billing, compEnd);
        const row = db.find("subscriptions", SUB)!;
        expect(row.status).toBe("active");
        expect(row.cancelAt).toEqual(compEnd);
        expect(row.paypalCancelledAt).toBeNull();
        // The provider is still cancelled 48h before the comp ends.
        vi.setSystemTime(compEnd.getTime() - DAY);
        expect(matchesFilter(row, getSubscriptionsPendingPayPalCancellationQuery(SYSTEM))).toBe(true);
    });

    it("active row whose cancelAt already passed: the comp replaces it (cancel-expired leaves it active)", async () => {
        const { db, billing, lifecycle, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(-1), cancelAt: daysFromNow(-1) })]));
        await comp(billing, daysFromNow(30));
        expect(db.find("subscriptions", SUB)).not.toHaveProperty("cancelAt");
        await cancelExpiredSubscriptions(lifecycle);
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(tenantStatus()).toBe("active");
    });

    it("is refused while the tenant has a scheduled plan change, writing nothing", async () => {
        const scheduled = makeSub({ _id: NEXT, status: "scheduled", planId: "0000000000000000000000e2", scheduledActivationDate: daysFromNow(5) });
        const { db, billing } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(5), cancelAt: daysFromNow(5) }), scheduled]));
        await expect(comp(billing, daysFromNow(30))).rejects.toThrow(/scheduled plan change/);
        expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(db.find("subscriptions", SUB)!.cancelAt).toEqual(expect.any(Date));
    });
});
