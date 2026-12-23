/**
 * Spec test for the platform subscription state machine (README
 * "Subscription state transitions"). Governing rule: a subscription's status
 * follows verified money for the CURRENT period, not event arrival order.
 *
 * Every cell (start state x event) and the out-of-order pairs run for both
 * providers through `dispatchWebhookEvent` on the in-memory db; after each
 * sequence the final status is asserted and so is the invariant:
 *   active    => a verified payment covers the current period, or the
 *                period ended (periodEnd <= now) within the unpaid sweep's
 *                grace, or a new subscription authorized before any charge
 *                or failure;
 *   suspended (no other active) => nothing covers the current period;
 *   tenant paused => no active subscription (every activation unpauses).
 * The tenant column: an ended / suspended subscription leaves the workspace
 * read-only (`paused`) unless another active plan remains; a failed charge
 * pauses only after the unpaid grace following the period end (ACTIVE_DUE is
 * inside it, ACTIVE_LAPSED past it), a refund at once.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { dispatchWebhookEvent } from "../helpers/webhookDispatcher";
import { coversCurrentPeriod } from "../helpers/activationGuard";
import { activatePaidSubscriptions } from "../helpers/subscriptionLifecycle";
import { DEFAULT_UNPAID_GRACE_DAYS } from "../helpers/unpaidActiveSweep";
import type { CanonicalPaymentEvent } from "../interface";
import type { SubscriptionDoc } from "../documents";
import { createMemoryDb, type MemoryTables, type Row } from "./memoryDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));

type Provider = "mercadopago" | "paypal";

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const FREE_PLAN = "0000000000000000000000e0";
const SUB = "0000000000000000000000b1";
const OTHER = "0000000000000000000000b0";
const DAY = 24 * 60 * 60 * 1000;
const PRICE = 10;
const PRORATION = 4;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

// ==================== start states ====================

type StartState = "NEW" | "UPGRADE" | "ACTIVE_PAID" | "ACTIVE_DUE" | "ACTIVE_LAPSED" | "SUSPENDED" | "SUSPENDED_NEWER" | "CANCELLED";

/** Tenant status each start state implies (no active plan = read-only). */
const START_TENANT: Record<StartState, "active" | "paused"> = {
    NEW: "paused",
    UPGRADE: "active",
    ACTIVE_PAID: "active",
    ACTIVE_DUE: "active",
    ACTIVE_LAPSED: "active",
    SUSPENDED: "paused",
    SUSPENDED_NEWER: "active",
    CANCELLED: "paused",
};

function makeSub(overrides: Row = {}): Row {
    return {
        _id: SUB, tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT, billingAccountCustomerId: TENANT,
        planId: "0000000000000000000000e1", planName: "Pro", price: PRICE, currency: "USD", interval: "month", intervalCount: 1,
        billToDisplay: { name: "Owner", email: "owner@acme.test" }, status: "active",
        currentPeriodStart: daysFromNow(-40), currentPeriodEnd: daysFromNow(-10), createdAt: daysFromNow(-50), meta: {},
        ...overrides,
    };
}

function otherActive(createdDaysAgo: number): Row {
    return makeSub({ _id: OTHER, createdAt: daysFromNow(-createdDaysAgo), currentPeriodEnd: daysFromNow(20) });
}

/** A verified paid invoice (and its provider transaction) for the period ending at `periodEnd`. */
function previousPaidPeriod(provider: Provider, periodEnd: Date): MemoryTables {
    const invoiceId = "0000000000000000000000d0";
    const transactionId = "0000000000000000000000f0";
    return {
        invoices: [{
            _id: invoiceId, tenantId: SYSTEM, subscriptionId: SUB, payerCustomerId: TENANT, status: "paid", provider,
            amountDue: PRICE, currency: "USD", periodStart: new Date(periodEnd.getTime() - 30 * DAY), periodEnd, transactions: [transactionId],
        }],
        transactions: [{
            _id: transactionId, tenantId: SYSTEM, invoiceId, provider, transactionId: `${provider}-prev`, status: "paid", amount: PRICE, currency: "USD",
        }],
    };
}

function startTables(state: StartState, provider: Provider): MemoryTables {
    const session = (status: string): Row => ({
        _id: "0000000000000000000000c1", tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: SUB,
        provider, providerSessionId: "PROV-SUB", status,
    });
    const base = { tenants: [{ _id: TENANT, name: "Acme", slug: "acme", status: START_TENANT[state] }] };
    switch (state) {
        case "NEW":
            return { ...base, subscriptions: [makeSub({ status: "payment_session_pending", createdAt: daysFromNow(0) })], checkoutSessions: [session("pending")] };
        case "UPGRADE":
            return {
                ...base,
                subscriptions: [
                    otherActive(60),
                    makeSub({ status: "payment_session_pending", price: 20, createdAt: daysFromNow(0), currentPeriodEnd: daysFromNow(15), meta: { proratedAmount: PRORATION } }),
                ],
                checkoutSessions: [session("pending")],
            };
        case "ACTIVE_PAID": // made paid by the setup event (see SETUP)
            return { ...base, subscriptions: [makeSub()], checkoutSessions: [session("approved")] };
        case "ACTIVE_DUE": // renewal just due after a verified paid period: inside the unpaid sweep's grace
            return {
                ...base,
                subscriptions: [makeSub({ currentPeriodEnd: daysFromNow(-1) })],
                checkoutSessions: [session("approved")],
                ...previousPaidPeriod(provider, daysFromNow(-1)),
            };
        case "ACTIVE_LAPSED": // unpaid past the grace (the sweep in report mode left it active)
            return { ...base, subscriptions: [makeSub({ currentPeriodEnd: daysFromNow(-10) })], checkoutSessions: [session("approved")] };
        case "SUSPENDED":
            return { ...base, subscriptions: [makeSub({ status: "suspended" })], checkoutSessions: [session("approved")] };
        case "SUSPENDED_NEWER":
            return { ...base, subscriptions: [otherActive(5), makeSub({ status: "suspended" })], checkoutSessions: [session("approved")] };
        case "CANCELLED":
            return { ...base, subscriptions: [makeSub({ status: "cancelled" })], checkoutSessions: [session("approved")] };
    }
}

// ==================== events ====================

type EventName = "auth" | "full" | "full2" | "pro" | "fail" | "failLate" | "proFailLate" | "psusp" | "refundFull" | "reverseFull" | "refundFull1";

let eventSeq = 0;
function buildEvent(name: EventName, provider: Provider): CanonicalPaymentEvent {
    eventSeq += 1;
    const base = { tenantId: SYSTEM, providerEventId: `${name}-${eventSeq}`, raw: {}, occurredAt: new Date().toISOString() };
    const ref = provider === "paypal" ? { providerSubscriptionId: "PROV-SUB" } : { subscriptionId: SUB };
    const longAgo = new Date(Date.now() - 365 * DAY).toISOString();
    switch (name) {
        case "auth":
            return { ...base, type: "subscription.activated", providerSubscriptionId: "PROV-SUB" };
        case "full":
            return { ...base, type: "subscription.payment_completed", ...ref, amount: PRICE, currency: "USD", captureId: `${provider}-full-1` };
        case "full2":
            return { ...base, type: "subscription.payment_completed", ...ref, amount: PRICE, currency: "USD", captureId: `${provider}-full-2` };
        case "pro":
            return { ...base, type: "subscription.payment_completed", ...ref, amount: PRORATION, currency: "USD", captureId: `${provider}-pro-1` };
        case "fail":
            return { ...base, type: "subscription.payment_failed", ...ref };
        case "failLate": // a failure from before the latest success, delivered late
            return { ...base, type: "subscription.payment_failed", ...ref, occurredAt: longAgo };
        case "proFailLate":
            return { ...base, type: "subscription.payment_failed", ...ref, ...(provider === "mercadopago" ? { chargeKind: "proration" as const } : {}), occurredAt: longAgo };
        case "psusp":
            return { ...base, type: "subscription.suspended", providerSubscriptionId: "PROV-SUB" };
        case "refundFull":
            return { ...base, type: "payment.refunded", captureId: `${provider}-full-2` };
        case "refundFull1":
            return { ...base, type: "payment.refunded", captureId: `${provider}-full-1` };
        case "reverseFull":
            return { ...base, type: "payment.reversed", captureId: `${provider}-full-2` };
    }
}

/** Events that turn a start state into itself (ACTIVE_PAID is ACTIVE_DUE after a paid renewal). */
const SETUP: Partial<Record<StartState, EventName[]>> = { ACTIVE_PAID: ["full"] };

// ==================== harness ====================

async function run(state: StartState, events: EventName[], provider: Provider) {
    const db = createMemoryDb(startTables(state, provider));
    const deps = {
        getDataFromDb: db.getDataFromDb,
        addItemToDb: db.addItemToDb,
        updateItemFromDb: db.updateItemFromDb,
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        models: {},
    };
    for (const name of [...(SETUP[state] ?? []), ...events]) {
        await dispatchWebhookEvent(buildEvent(name, provider), deps, provider);
    }
    return { db, deps };
}

async function assertInvariant(db: ReturnType<typeof createMemoryDb>, state: StartState) {
    const sub = db.find("subscriptions", SUB)! as unknown as SubscriptionDoc;
    const covered = await coversCurrentPeriod(sub, SYSTEM, { getDataFromDb: db.getDataFromDb, models: {} });
    const othersActive = db.tables.subscriptions!.some((row) => row._id !== SUB && row.status === "active");
    if (sub.status === "active") {
        const periodEnd = new Date(String(sub.currentPeriodEnd)).getTime();
        const inGrace = periodEnd <= Date.now() && periodEnd > Date.now() - DEFAULT_UNPAID_GRACE_DAYS * DAY;
        const neverCharged =
            state === "NEW" && (db.tables.transactions ?? []).length === 0 && !sub.meta?.lastPaymentFailure;
        expect(covered || inGrace || neverCharged, "active without money for the current period").toBe(true);
        expect(othersActive, "two active subscriptions").toBe(false);
    }
    if (sub.status === "suspended" && !othersActive) {
        expect(covered, "suspended although the current period is paid").toBe(false);
    }
    if (db.find("tenants", TENANT)!.status === "paused") {
        expect(sub.status !== "active" && !othersActive, "tenant paused while a subscription is active").toBe(true);
    }
}

beforeEach(() => {
    vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", FREE_PLAN);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

// ==================== the table ====================

/** [start state, events, expected final status of SUB, expected tenant status]. Same for both providers. */
const CELLS: Array<[StartState, EventName[], string, "active" | "paused"]> = [
    // single events
    ["NEW", ["auth"], "active", "active"],
    ["NEW", ["full"], "pending_activation", "paused"],
    ["NEW", ["pro"], "pending_activation", "paused"],
    ["NEW", ["fail"], "payment_session_pending", "paused"],
    ["NEW", ["psusp"], "payment_session_pending", "paused"],
    ["NEW", ["fail", "auth"], "payment_session_pending", "paused"],
    ["NEW", ["fail", "auth", "full"], "active", "active"],
    ["NEW", ["fail", "full", "auth"], "active", "active"],
    ["UPGRADE", ["auth"], "payment_session_pending", "active"],
    ["UPGRADE", ["full"], "pending_activation", "active"],
    ["UPGRADE", ["pro"], "pending_activation", "active"],
    ["UPGRADE", ["fail"], "payment_session_pending", "active"],
    ["UPGRADE", ["psusp"], "payment_session_pending", "active"],
    ["ACTIVE_PAID", ["auth"], "active", "active"],
    ["ACTIVE_PAID", ["full2"], "active", "active"],
    ["ACTIVE_PAID", ["pro"], "active", "active"],
    ["ACTIVE_PAID", ["fail"], "active", "active"],
    ["ACTIVE_PAID", ["psusp"], "active", "active"],
    ["ACTIVE_DUE", ["auth"], "active", "active"],
    ["ACTIVE_DUE", ["full"], "active", "active"],
    ["ACTIVE_DUE", ["pro"], "active", "active"],
    ["ACTIVE_DUE", ["fail"], "suspended", "active"],
    ["ACTIVE_DUE", ["psusp"], "suspended", "active"],
    ["ACTIVE_LAPSED", ["fail"], "suspended", "paused"],
    ["ACTIVE_LAPSED", ["psusp"], "suspended", "paused"],
    ["ACTIVE_LAPSED", ["full"], "active", "active"],
    ["ACTIVE_LAPSED", ["fail", "full"], "active", "active"],
    ["SUSPENDED", ["auth"], "suspended", "paused"],
    ["SUSPENDED", ["full"], "active", "active"],
    ["SUSPENDED", ["pro"], "suspended", "paused"],
    ["SUSPENDED", ["fail"], "suspended", "paused"],
    ["SUSPENDED", ["psusp"], "suspended", "paused"],
    ["SUSPENDED_NEWER", ["auth"], "suspended", "active"],
    ["SUSPENDED_NEWER", ["full"], "suspended", "active"],
    ["SUSPENDED_NEWER", ["pro"], "suspended", "active"],
    ["SUSPENDED_NEWER", ["fail"], "suspended", "active"],
    ["SUSPENDED_NEWER", ["psusp"], "suspended", "active"],
    ["CANCELLED", ["auth"], "cancelled", "paused"],
    ["CANCELLED", ["full"], "cancelled", "paused"],
    ["CANCELLED", ["pro"], "cancelled", "paused"],
    ["CANCELLED", ["fail"], "cancelled", "paused"],
    ["CANCELLED", ["psusp"], "cancelled", "paused"],
    // authorization before / after payment
    ["NEW", ["auth", "full"], "active", "active"],
    ["NEW", ["full", "auth"], "active", "active"],
    ["UPGRADE", ["auth", "pro"], "active", "active"],
    ["UPGRADE", ["pro", "auth"], "active", "active"],
    ["UPGRADE", ["auth", "fail", "pro"], "active", "active"],
    ["UPGRADE", ["fail", "auth"], "payment_session_pending", "active"],
    // failure after success / success after failure
    ["ACTIVE_DUE", ["full", "failLate"], "active", "active"],
    ["ACTIVE_DUE", ["full", "fail"], "active", "active"],
    ["ACTIVE_DUE", ["full", "psusp"], "active", "active"],
    ["ACTIVE_DUE", ["fail", "full"], "active", "active"],
    ["ACTIVE_DUE", ["psusp", "full"], "active", "active"],
    ["ACTIVE_DUE", ["fail", "auth"], "suspended", "active"],
    ["ACTIVE_DUE", ["fail", "auth", "full"], "active", "active"],
    ["UPGRADE", ["auth", "pro", "proFailLate"], "active", "active"],
    ["SUSPENDED", ["full", "auth"], "active", "active"],
    ["SUSPENDED", ["auth", "full"], "active", "active"],
    // duplicates
    ["NEW", ["auth", "auth"], "active", "active"],
    ["ACTIVE_DUE", ["full", "full"], "active", "active"],
    ["ACTIVE_DUE", ["fail", "fail"], "suspended", "active"],
    ["SUSPENDED", ["auth", "auth"], "suspended", "paused"],
    // refunds / reversals
    ["ACTIVE_PAID", ["refundFull1"], "suspended", "paused"],
    ["ACTIVE_PAID", ["full2", "refundFull1"], "active", "active"],
    ["ACTIVE_PAID", ["full2", "refundFull"], "active", "active"],
    ["ACTIVE_PAID", ["full2", "refundFull1", "refundFull"], "suspended", "paused"],
    ["ACTIVE_PAID", ["full2", "refundFull1", "reverseFull"], "suspended", "paused"],
];

describe.each(["mercadopago", "paypal"] as const)("%s: status follows verified money", (provider) => {
    it.each(CELLS)("%s + %j => %s, tenant %s", async (state, events, expected, tenant) => {
        const { db } = await run(state, events, provider);
        await assertInvariant(db, state);
        expect(db.find("subscriptions", SUB)!.status).toBe(expected);
        expect(db.find("tenants", TENANT)!.status).toBe(tenant);
    });

    it("a duplicate payment event records one invoice", async () => {
        const { db } = await run("ACTIVE_DUE", ["full", "full"], provider);
        // ACTIVE_DUE starts with the previous period's paid invoice: one more.
        expect(db.tables.invoices!.filter((invoice) => invoice.subscriptionId === SUB)).toHaveLength(2);
    });

    it("an activation never supersedes a newer active subscription", async () => {
        const { db } = await run("SUSPENDED_NEWER", ["full", "auth"], provider);
        expect(db.find("subscriptions", OTHER)!.status).toBe("active");
        expect(db.find("subscriptions", OTHER)!.meta).not.toHaveProperty("pendingProviderCancel");
    });
});

// ==================== activate-paid cron uses the same rule ====================

describe("activate-paid cron", () => {
    it("never activates a paid pending row over a NEWER active subscription: audits it once, ends it and queues its provider cancellation", async () => {
        const tables = startTables("NEW", "paypal");
        tables.subscriptions = [otherActive(0), makeSub({ status: "payment_session_pending", createdAt: daysFromNow(-3) })];
        const db = createMemoryDb(tables);
        const webhookDeps = { getDataFromDb: db.getDataFromDb, addItemToDb: db.addItemToDb, updateItemFromDb: db.updateItemFromDb, secureBroadcast: vi.fn(), models: {} };
        await dispatchWebhookEvent(buildEvent("full", "paypal"), webhookDeps, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("pending_activation");

        const deps = { ...webhookDeps, initializePaymentProvider: vi.fn(), sendEmails: vi.fn(), systemTenantId: SYSTEM };
        await activatePaidSubscriptions(deps);
        await activatePaidSubscriptions(deps);

        expect(db.find("subscriptions", SUB)!.status).toBe("cancelled");
        expect(db.find("subscriptions", OTHER)!.status).toBe("active");
        expect(db.find("subscriptions", SUB)!.meta).toMatchObject({
            activationRefused: { reason: expect.stringMatching(/newer/) },
            pendingProviderCancel: { reason: "newer_subscription_active", supersededBy: OTHER },
        });
        expect((db.tables.auditLogs ?? []).filter((log) => log.action === "billing.subscription.paid_activation_refused")).toHaveLength(1);
    });

    it.each([
        ["a NEWER plan is active: ended, its provider cancellation queued", 0, "cancelled"],
        ["only an OLDER plan is active: keeps waiting for its payment", 60, "pending_activation"],
    ])("an authorized row without a verified payment, %s", async (_label, otherAgeDays, expected) => {
        const tables = startTables("NEW", "paypal");
        const providerSubscription = { provider: "paypal", id: "I-1", merchantAccountId: null, authorizedAt: new Date() };
        tables.subscriptions = [otherActive(otherAgeDays), makeSub({ status: "pending_activation", createdAt: daysFromNow(-3), providerSubscription })];
        const db = createMemoryDb(tables);
        await activatePaidSubscriptions({
            getDataFromDb: db.getDataFromDb, addItemToDb: db.addItemToDb, updateItemFromDb: db.updateItemFromDb, secureBroadcast: vi.fn(),
            models: {}, initializePaymentProvider: vi.fn(), sendEmails: vi.fn(), systemTenantId: SYSTEM,
        });
        const row = db.find("subscriptions", SUB)!;
        expect(row.status).toBe(expected);
        expect(!!(row.meta as { pendingProviderCancel?: unknown }).pendingProviderCancel).toBe(expected === "cancelled");
        expect(db.find("subscriptions", OTHER)!.status).toBe("active");
        // Nothing valid was paid, so the operator is not told to refund it.
        const actions = (db.tables.auditLogs ?? []).map((log) => log.action);
        expect(actions).toEqual(expected === "cancelled" ? ["billing.subscription.unpaid_activation_refused"] : []);
    });

    describe.each(["mercadopago", "paypal"] as const)("%s: an authorized upgrade whose proration never arrived", (provider) => {
        async function authorizeThenRunJob(otherAgeDays: number) {
            const tables = startTables("UPGRADE", provider);
            tables.subscriptions![0] = otherActive(60);
            const db = createMemoryDb(tables);
            const deps = racingDeps(db);
            await dispatchWebhookEvent(buildEvent("auth", provider), deps, provider);
            expect(db.find("subscriptions", SUB)!.status).toBe("payment_session_pending");
            // The customer then checks out another plan, which becomes active.
            db.find("subscriptions", OTHER)!.createdAt = daysFromNow(-otherAgeDays);
            const job = { ...deps, initializePaymentProvider: vi.fn(), sendEmails: vi.fn(), systemTenantId: SYSTEM };
            await activatePaidSubscriptions(job);
            await activatePaidSubscriptions(job);
            return db;
        }

        it("ends once a newer plan is active, so the provider never bills both", async () => {
            const db = await authorizeThenRunJob(-1);
            expect(db.find("subscriptions", SUB)).toMatchObject({
                status: "cancelled",
                meta: { pendingProviderCancel: { reason: "newer_subscription_active", supersededBy: OTHER } },
            });
            expect(db.find("subscriptions", OTHER)!.status).toBe("active");
            expect((db.tables.auditLogs ?? []).map((log) => log.action)).toEqual(["billing.subscription.unpaid_activation_refused"]);
        });

        it("keeps waiting while only the older plan is active", async () => {
            const db = await authorizeThenRunJob(60);
            expect(db.find("subscriptions", SUB)!.status).toBe("payment_session_pending");
            expect(db.tables.auditLogs ?? []).toEqual([]);
        });
    });

    it("leaves a checkout nobody approved alone", async () => {
        const tables = startTables("NEW", "paypal");
        tables.subscriptions = [otherActive(0), makeSub({ status: "payment_session_pending", createdAt: daysFromNow(-3) })];
        const db = createMemoryDb(tables);
        await activatePaidSubscriptions({ ...racingDeps(db), initializePaymentProvider: vi.fn(), sendEmails: vi.fn(), systemTenantId: SYSTEM });
        expect(db.find("subscriptions", SUB)!.status).toBe("payment_session_pending");
    });

    it("still activates a paid pending row that replaces an OLDER plan", async () => {
        const tables = startTables("NEW", "paypal");
        tables.subscriptions = [otherActive(60), makeSub({ status: "payment_session_pending", createdAt: daysFromNow(0) })];
        const db = createMemoryDb(tables);
        const webhookDeps = { getDataFromDb: db.getDataFromDb, addItemToDb: db.addItemToDb, updateItemFromDb: db.updateItemFromDb, secureBroadcast: vi.fn(), models: {} };
        await dispatchWebhookEvent(buildEvent("full", "paypal"), webhookDeps, "paypal");
        await activatePaidSubscriptions({ ...webhookDeps, initializePaymentProvider: vi.fn(), sendEmails: vi.fn(), systemTenantId: SYSTEM });
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(db.find("subscriptions", OTHER)!.status).toBe("cancelled");
    });
});

// ==================== compare-and-set on status writes ====================

describe("activation is a compare-and-set on the status read", () => {
    it("a status change between read and write fails the event (retried), nothing activated", async () => {
        const db = createMemoryDb(startTables("NEW", "paypal"));
        let reads = 0;
        // Simulate a concurrent writer: the row is cancelled right after the activation read it.
        const getDataFromDb = vi.fn(async (query: Parameters<typeof db.getDataFromDb>[0]) => {
            const rows = await db.getDataFromDb(query);
            if (query.category === "subscriptions" && (rows as Row[]).some((row) => row._id === SUB) && ++reads === 1) {
                db.find("subscriptions", SUB)!.status = "cancelled";
            }
            return rows;
        }) as unknown as typeof db.getDataFromDb;
        const deps = { getDataFromDb, addItemToDb: db.addItemToDb, updateItemFromDb: db.updateItemFromDb, secureBroadcast: vi.fn(), models: {} };

        await expect(dispatchWebhookEvent(buildEvent("auth", "paypal"), deps, "paypal")).rejects.toThrow(/matched no document/);
        expect(db.find("subscriptions", SUB)!.status).toBe("cancelled");
        expect(db.tables.webhookEvents ?? []).toHaveLength(1); // claim kept as failed / released for the retry
    });

    it("the first-payment step never overwrites a row activated meanwhile", async () => {
        const db = createMemoryDb(startTables("NEW", "paypal"));
        const getDataFromDb = vi.fn(async (query: Parameters<typeof db.getDataFromDb>[0]) => {
            const rows = await db.getDataFromDb(query);
            if (query.category === "subscriptions") db.find("subscriptions", SUB)!.status = "active";
            return rows;
        }) as unknown as typeof db.getDataFromDb;
        const deps = { getDataFromDb, addItemToDb: db.addItemToDb, updateItemFromDb: db.updateItemFromDb, secureBroadcast: vi.fn(), models: {} };
        await dispatchWebhookEvent(buildEvent("full", "paypal"), deps, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
    });
});

// ==================== concurrent failure + payment ====================

function racingDeps(db: ReturnType<typeof createMemoryDb>) {
    return { getDataFromDb: db.getDataFromDb, addItemToDb: db.addItemToDb, updateItemFromDb: db.updateItemFromDb, secureBroadcast: vi.fn(), models: {} };
}

describe("a failure racing a payment never leaves a paid row suspended", () => {
    it("payment lands between the failure's coverage check and its suspend write: reverted to active", async () => {
        const db = createMemoryDb(startTables("ACTIVE_DUE", "paypal"));
        const deps = racingDeps(db);
        let raced = false;
        deps.updateItemFromDb = vi.fn(async (query: Parameters<typeof db.updateItemFromDb>[0]) => {
            const $set = (query.customUpdateField as Row | undefined)?.$set as Row | undefined;
            if (!raced && $set?.status === "suspended") {
                raced = true;
                await dispatchWebhookEvent(buildEvent("full", "paypal"), { ...deps, updateItemFromDb: db.updateItemFromDb }, "paypal");
            }
            return db.updateItemFromDb(query);
        }) as unknown as typeof db.updateItemFromDb;
        await dispatchWebhookEvent(buildEvent("fail", "paypal"), deps, "paypal");
        expect(raced).toBe(true);
        await assertInvariant(db, "ACTIVE_DUE");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
    });

    it("payment lands meanwhile but the tenant activated another subscription: no revert (one active)", async () => {
        const db = createMemoryDb(startTables("ACTIVE_DUE", "paypal"));
        const deps = racingDeps(db);
        let raced = false;
        deps.updateItemFromDb = vi.fn(async (query: Parameters<typeof db.updateItemFromDb>[0]) => {
            const $set = (query.customUpdateField as Row | undefined)?.$set as Row | undefined;
            if (!raced && $set?.status === "suspended") {
                raced = true;
                await dispatchWebhookEvent(buildEvent("full", "paypal"), { ...deps, updateItemFromDb: db.updateItemFromDb }, "paypal");
                db.tables.subscriptions!.push(otherActive(0)); // e.g. a new checkout activated meanwhile
            }
            return db.updateItemFromDb(query);
        }) as unknown as typeof db.updateItemFromDb;
        await dispatchWebhookEvent(buildEvent("fail", "paypal"), deps, "paypal");
        expect(raced).toBe(true);
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
        expect(db.tables.subscriptions!.filter((row) => row.status === "active")).toHaveLength(1);
        expect(db.find("tenants", TENANT)!.status).toBe("active");
    });

    it("failure suspends while the payment is being recorded: the payment re-reads the status and reactivates", async () => {
        const db = createMemoryDb(startTables("ACTIVE_DUE", "paypal"));
        const deps = racingDeps(db);
        let raced = false;
        deps.addItemToDb = vi.fn(async (query: Parameters<typeof db.addItemToDb>[0]) => {
            if (!raced && query.category === "invoices") {
                raced = true;
                await dispatchWebhookEvent(buildEvent("fail", "paypal"), { ...deps, addItemToDb: db.addItemToDb }, "paypal");
                expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
            }
            return db.addItemToDb(query);
        }) as unknown as typeof db.addItemToDb;
        await dispatchWebhookEvent(buildEvent("full", "paypal"), deps, "paypal");
        expect(raced).toBe(true);
        await assertInvariant(db, "ACTIVE_DUE");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
    });
});

describe("a running comp outweighs a failure", () => {
    it("ACTIVE_DUE with compedBy.until in the future stays active on payment_failed", async () => {
        const tables = startTables("ACTIVE_DUE", "mercadopago");
        tables.subscriptions![0]!.meta = { compedBy: { until: daysFromNow(10), by: "owner" } };
        const db = createMemoryDb(tables);
        await dispatchWebhookEvent(buildEvent("fail", "mercadopago"), racingDeps(db), "mercadopago");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
    });

    it("an expired comp does not", async () => {
        const tables = startTables("ACTIVE_DUE", "mercadopago");
        tables.subscriptions![0]!.meta = { compedBy: { until: daysFromNow(-1), by: "owner" } };
        const db = createMemoryDb(tables);
        await dispatchWebhookEvent(buildEvent("fail", "mercadopago"), racingDeps(db), "mercadopago");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
    });
});

describe("refund replay", () => {
    it("an already_processed refund still runs the (idempotent) suspend step", async () => {
        const db = createMemoryDb(startTables("ACTIVE_DUE", "paypal"));
        const deps = racingDeps(db);
        await dispatchWebhookEvent(buildEvent("full2", "paypal"), deps, "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        // An earlier delivery refunded the money, then crashed before its suspend step.
        const tx = db.tables.transactions!.find((row) => row.transactionId === "paypal-full-2")!;
        tx.status = "refunded";
        db.find("invoices", String(tx.invoiceId))!.status = "refunded";
        const result = await dispatchWebhookEvent(buildEvent("refundFull", "paypal"), deps, "paypal");
        expect(result.status).toBe("already_processed");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
    });
});

describe("a late-recorded payment for an older period does not outweigh a newer failure", () => {
    it("suspends: the only payment after the failure paid a period that ended before it", async () => {
        const tables = startTables("ACTIVE_DUE", "mercadopago");
        tables.invoices = [{ _id: "0000000000000000000000d9", tenantId: SYSTEM, subscriptionId: SUB, status: "paid", amount: PRICE, periodStart: daysFromNow(-70), periodEnd: daysFromNow(-40) }];
        tables.transactions = [{ _id: "0000000000000000000000f9", tenantId: SYSTEM, invoiceId: "0000000000000000000000d9", status: "paid", amount: PRICE, createdAt: new Date() }];
        const db = createMemoryDb(tables);
        const fail = { ...buildEvent("fail", "mercadopago"), occurredAt: new Date(Date.now() - 60 * 60 * 1000).toISOString() };
        await dispatchWebhookEvent(fail, racingDeps(db), "mercadopago");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
    });
});

describe("partial refunds", () => {
    function refund(provider: Provider, amount: number, refundedTotal?: number): CanonicalPaymentEvent {
        return { ...buildEvent("refundFull", provider), amount, ...(refundedTotal === undefined ? {} : { refundedTotal }) };
    }

    it.each<Provider>(["paypal", "mercadopago"])("%s: a partial refund is recorded, the invoice stays paid, nothing is suspended", async (provider) => {
        const db = createMemoryDb(startTables("ACTIVE_DUE", provider));
        const deps = racingDeps(db);
        await dispatchWebhookEvent(buildEvent("full2", provider), deps, provider);
        const result = await dispatchWebhookEvent(refund(provider, 3), deps, provider);
        expect(result.status).toBe("processed");
        const tx = db.tables.transactions!.find((row) => row.transactionId === `${provider}-full-2`)!;
        expect(tx.status).toBe("paid");
        expect(db.find("invoices", String(tx.invoiceId))!.status).toBe("paid");
        expect((tx.meta as Row).partialRefunds).toEqual([expect.objectContaining({ amount: 3, refundedTotal: 3 })]);
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
    });

    it("partial refunds that add up to the charge make a full refund (cumulative)", async () => {
        const db = createMemoryDb(startTables("ACTIVE_DUE", "paypal"));
        const deps = racingDeps(db);
        await dispatchWebhookEvent(buildEvent("full2", "paypal"), deps, "paypal");
        await dispatchWebhookEvent(refund("paypal", 4), deps, "paypal");
        await dispatchWebhookEvent(refund("paypal", 6), deps, "paypal"); // no cumulative field: summed
        const tx = db.tables.transactions!.find((row) => row.transactionId === "paypal-full-2")!;
        expect(tx.status).toBe("refunded");
        expect(db.find("subscriptions", SUB)!.status).toBe("suspended");
    });

    function refundOf(refundId: string, amount: number, refundedTotal?: number): CanonicalPaymentEvent {
        return { ...refund("paypal", amount, refundedTotal), refundId };
    }
    const fullTwo = (db: ReturnType<typeof createMemoryDb>) => db.tables.transactions!.find((row) => row.transactionId === "paypal-full-2")!;

    async function paidRenewal() {
        const db = createMemoryDb(startTables("ACTIVE_DUE", "paypal"));
        const deps = racingDeps(db);
        await dispatchWebhookEvent(buildEvent("full2", "paypal"), deps, "paypal");
        return { db, deps };
    }

    // Regression: PayPal sends one refund as PAYMENT.CAPTURE.REFUNDED and
    // PAYMENT.REFUND.COMPLETED (two event ids, one refund resource id).
    it.each([
        ["with the provider's cumulative total", 3 as number | undefined, 7 as number | undefined],
        ["with amounts only", undefined, undefined],
    ])("one refund delivered under two event types is counted once (%s)", async (_label, total1, total2) => {
        const { db, deps } = await paidRenewal();
        await dispatchWebhookEvent(refundOf("REFUND-1", 3, total1), deps, "paypal");
        const duplicate = await dispatchWebhookEvent(refundOf("REFUND-1", 3, total1), deps, "paypal");
        expect(duplicate.status).toBe("already_processed");
        await dispatchWebhookEvent(refundOf("REFUND-2", 4, total2), deps, "paypal");
        const tx = fullTwo(db);
        expect(tx.status).toBe("paid"); // 7 of 10 refunded
        expect(((tx.meta as Row).partialRefunds as Row[]).map((entry) => [entry.refundId, entry.refundedTotal])).toEqual([
            ["REFUND-1", 3],
            ["REFUND-2", 7],
        ]);
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
    });

    it("the provider's cumulative total alone decides, not the recorded partials plus this amount", async () => {
        const { db, deps } = await paidRenewal();
        await dispatchWebhookEvent(refundOf("REFUND-1", 4), deps, "paypal"); // recorded as 4
        await dispatchWebhookEvent(refundOf("REFUND-2", 6, 9), deps, "paypal"); // provider: 9 refunded so far
        const tx = fullTwo(db);
        expect(tx.status).toBe("paid");
        expect(((tx.meta as Row).partialRefunds as Row[]).at(-1)).toEqual(expect.objectContaining({ refundId: "REFUND-2", refundedTotal: 9 }));
    });

    // Regression (lost update): two partial refunds without provider totals,
    // each computed from a transaction read before the other was recorded.
    it("concurrent partial refunds: the stale one misses its compare-and-set and its retry sees both (full refund)", async () => {
        const { db, deps } = await paidRenewal();
        const r1 = refundOf("REFUND-1", 6);
        let raced = false;
        const getDataFromDb = vi.fn(async (query: Parameters<typeof db.getDataFromDb>[0]) => {
            const rows = await db.getDataFromDb(query); // R1's read, before R2 is recorded
            if (!raced && query.category === "transactions") {
                raced = true;
                await dispatchWebhookEvent(refundOf("REFUND-2", 4), deps, "paypal");
            }
            return rows;
        }) as unknown as typeof db.getDataFromDb;

        await expect(dispatchWebhookEvent(r1, { ...deps, getDataFromDb }, "paypal")).rejects.toThrow(/matched no document/);
        expect(raced).toBe(true);
        await dispatchWebhookEvent(r1, deps, "paypal"); // the provider's retry

        const tx = fullTwo(db);
        expect(tx.status).toBe("refunded"); // 6 + 4 = the whole charge
        expect(db.find("invoices", String(tx.invoiceId))!.status).toBe("refunded");
    });

    it("the provider's cumulative total wins over this refund's amount", async () => {
        const db = createMemoryDb(startTables("ACTIVE_DUE", "paypal"));
        const deps = racingDeps(db);
        await dispatchWebhookEvent(buildEvent("full2", "paypal"), deps, "paypal");
        await dispatchWebhookEvent(refund("paypal", 2, PRICE), deps, "paypal"); // earlier partials never delivered
        expect(db.tables.transactions!.find((row) => row.transactionId === "paypal-full-2")!.status).toBe("refunded");
    });
});

describe("an activation that loses its compare-and-set restores the plan it superseded", () => {
    function upgradeTables(status: string): MemoryTables {
        const tables = startTables("NEW", "paypal");
        tables.subscriptions = [otherActive(60), makeSub({ status, createdAt: daysFromNow(0) })];
        return tables;
    }

    it("webhook: the old plan is active again, unflagged, and the event is retried", async () => {
        const db = createMemoryDb(upgradeTables("payment_session_pending"));
        let reads = 0;
        const getDataFromDb = vi.fn(async (query: Parameters<typeof db.getDataFromDb>[0]) => {
            const rows = await db.getDataFromDb(query);
            if (query.category === "subscriptions" && (rows as Row[]).some((row) => row._id === SUB) && ++reads === 1) {
                db.find("subscriptions", SUB)!.status = "cancelled";
            }
            return rows;
        }) as unknown as typeof db.getDataFromDb;
        const deps = { ...racingDeps(db), getDataFromDb };
        await expect(dispatchWebhookEvent(buildEvent("auth", "paypal"), deps, "paypal")).rejects.toThrow(/matched no document/);
        const old = db.find("subscriptions", OTHER)!;
        expect(old.status).toBe("active");
        expect(old.meta).not.toHaveProperty("pendingProviderCancel");
        expect(old).not.toHaveProperty("cancelAt");
    });

    function cronDeps(db: ReturnType<typeof createMemoryDb>, raceTo: string) {
        const deps = { ...racingDeps(db), initializePaymentProvider: vi.fn(), sendEmails: vi.fn(), systemTenantId: SYSTEM };
        deps.updateItemFromDb = vi.fn(async (query: Parameters<typeof db.updateItemFromDb>[0]) => {
            if (query.id === SUB && (query.data as Row)?.status === "active") db.find("subscriptions", SUB)!.status = raceTo;
            return db.updateItemFromDb(query);
        }) as unknown as typeof db.updateItemFromDb;
        return deps;
    }

    it("cron: the row changed meanwhile -> old plan restored, the miss is reported", async () => {
        const db = createMemoryDb(upgradeTables("payment_session_pending"));
        await dispatchWebhookEvent(buildEvent("full", "paypal"), racingDeps(db), "paypal");
        expect(db.find("subscriptions", SUB)!.status).toBe("pending_activation");
        const result = await activatePaidSubscriptions(cronDeps(db, "cancelled"));
        expect(db.find("subscriptions", OTHER)!.status).toBe("active");
        expect(db.find("subscriptions", OTHER)!.meta).not.toHaveProperty("pendingProviderCancel");
        expect(result).toEqual(expect.objectContaining({ processed: 0, failed: 1 }));
    });

    it("cron: activated meanwhile by the webhook -> the old plan stays superseded", async () => {
        const db = createMemoryDb(upgradeTables("payment_session_pending"));
        await dispatchWebhookEvent(buildEvent("full", "paypal"), racingDeps(db), "paypal");
        const result = await activatePaidSubscriptions(cronDeps(db, "active"));
        expect(db.find("subscriptions", OTHER)!.status).toBe("cancelled");
        expect(db.find("subscriptions", OTHER)!.meta).toHaveProperty("pendingProviderCancel");
        expect(result.failed).toBe(0);
    });
});
