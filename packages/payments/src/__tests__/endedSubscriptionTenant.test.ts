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
import { resolveTenantStatusForEndedSubscription } from "../helpers/endedSubscriptionTenant";
import type { CanonicalPaymentEvent } from "../interface";
import type { SubscriptionDoc } from "../documents";
import { createMemoryDb, type MemoryTables, type Row } from "./memoryDb";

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
    const tenantStatus = () => db.find("tenants", TENANT)!.status;
    return { db, sendEmails, webhook, lifecycle, tenantStatus };
}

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
                db.tables.subscriptions.push(makeSub({ _id: NEXT })); // activated right after this read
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

    it("within the grace: tenant stays active until currentPeriodEnd + grace, then cancel-expired pauses it", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { db, sendEmails, webhook, lifecycle, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]));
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
        const { webhook, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]));
        await dispatchWebhookEvent(failed(), webhook, "paypal");
        expect(tenantStatus()).toBe("paused");
    });

    it("a covering payment inside the grace reactivates; the due sync then leaves the tenant active", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { db, sendEmails, webhook, lifecycle, tenantStatus } = setup(tables([makeSub({ currentPeriodEnd: daysFromNow(-1) })]));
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

    it.each([
        ["cancel-expired first", true],
        ["activate-scheduled first", false],
    ])("a downgrade to a scheduled plan: %s, the tenant ends on the new plan", async (_label, cancelFirst) => {
        const scheduled = makeSub({
            _id: NEXT, status: "scheduled", price: 0, planId: "0000000000000000000000e2", scheduledActivationDate: daysFromNow(-1),
            createdAt: daysFromNow(-5),
        });
        const { lifecycle, tenantStatus } = setup(tables([makeSub({ cancelAt: daysFromNow(-1) }), scheduled]));
        if (cancelFirst) await cancelExpiredSubscriptions(lifecycle);
        await activateScheduledSubscriptions(lifecycle);
        if (!cancelFirst) await cancelExpiredSubscriptions(lifecycle);
        expect(tenantStatus()).toBe("active");
    });
});
