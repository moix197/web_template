/**
 * Billing-off industries (industry-features C03): the single billing status
 * writer (`updateTenantStatusFromPlan`) and `expireTrials` never change a
 * workspace whose industry has billing off (`isBillingEnabledForIndustry`),
 * and billing-on workspaces behave as before. Each subscription is seeded as
 * if from a time billing was on, so the guard is exercised (normally none
 * exists for a billing-off workspace).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    activateScheduledSubscriptions,
    cancelExpiredSubscriptions,
    expireTrials,
} from "../helpers/subscriptionLifecycle";
import { sweepUnpaidActiveSubscriptions } from "../helpers/unpaidActiveSweep";
import { updateTenantStatusFromPlan } from "../helpers/tenantStatus";
import { dispatchWebhookEvent } from "../helpers/webhookDispatcher";
import type { CanonicalPaymentEvent } from "../interface";
import { isRecord, type DbReadQuery } from "../documents";
import { createMemoryDb, type MemoryTables, type Row } from "./memoryDb";
import { mockGetDataFromDb } from "./fakeDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));
vi.mock("@moix197/server-helpers", () => ({
    resolveRecipients: vi.fn().mockResolvedValue([]),
    getUserDisplay: vi.fn().mockResolvedValue({ name: "T", email: "t@t.com" }),
}));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const FREE_PLAN = "0000000000000000000000e0";
const PAID_PLAN = "0000000000000000000000e1";
const SUB = "0000000000000000000000b1";
const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

const BILLING_ON = "weddings";
const BILLING_OFF = "poc_a";
const isBillingEnabledForIndustry = (industry: unknown) => industry !== BILLING_OFF;

function makeSub(overrides: Row = {}): Row {
    return {
        _id: SUB, tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT, billingAccountCustomerId: TENANT,
        planId: PAID_PLAN, planName: "Pro", price: 20, currency: "USD", interval: "month", intervalCount: 1,
        billToDisplay: { name: "Owner", email: "owner@acme.test" }, status: "active",
        currentPeriodStart: daysFromNow(-35), currentPeriodEnd: daysFromNow(-5), cancelAt: null, meta: {},
        ...overrides,
    };
}

const expiredTrial = () =>
    makeSub({ planId: FREE_PLAN, price: 0, meta: { trial: { isTrial: true, startDate: daysFromNow(-15), endDate: daysFromNow(-1) } } });
const endedSubscription = () => makeSub({ cancelAt: daysFromNow(-1) });
const unpaidSubscription = () => makeSub();
const dueScheduledPaidPlan = () =>
    makeSub({ status: "scheduled", scheduledActivationDate: daysFromNow(-1), currentPeriodEnd: daysFromNow(30) });

/** `populate: { path: "parent_id" }` over the memory db (expireTrials reads the tenant through it). */
function populateParent(tables: MemoryTables, rows: unknown[], query: DbReadQuery): unknown[] {
    const paths = [query.populate ?? []].flat().map((p) => p.path);
    if (!paths.includes("parent_id")) return rows;
    return rows.map((row) => {
        if (!isRecord(row)) return row;
        const tenant = (tables.tenants ?? []).find((t) => String(t._id) === String(row.parent_id));
        return { ...row, parent_id: tenant ? structuredClone(tenant) : row.parent_id };
    });
}

function setup(industry: string, initialStatus: string, subscriptions: Row[], { predicate = true } = {}) {
    const db = createMemoryDb({
        tenants: [{ _id: TENANT, name: "Acme", slug: "acme", industry, status: initialStatus }],
        subscriptions,
        checkoutSessions: [{
            _id: "0000000000000000000000c1", tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: SUB,
            provider: "paypal", providerSessionId: "PROV-SUB", status: "approved",
        }],
    });
    const getDataFromDb = mockGetDataFromDb(async (query) => populateParent(db.tables, (await db.getDataFromDb(query)) ?? [], query));
    const deps = {
        getDataFromDb,
        updateItemFromDb: db.updateItemFromDb,
        addItemToDb: db.addItemToDb,
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        sendEmails: vi.fn().mockResolvedValue(undefined),
        initializePaymentProvider: vi.fn(),
        models: {},
        systemTenantId: SYSTEM,
        ...(predicate ? { isBillingEnabledForIndustry } : {}),
    };
    const tenantStatus = () => db.find("tenants", TENANT)!.status;
    const tenantWrites = () => db.updateItemFromDb.mock.calls.filter(([args]) => args.category === "tenants").length;
    return { db, deps, tenantStatus, tenantWrites };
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

describe("expireTrials", () => {
    it.each(["inactive", "active"])("billing on: an expired trial pauses the %s workspace and emails the bill-to", async (status) => {
        const { deps, tenantStatus } = setup(BILLING_ON, status, [expiredTrial()]);
        const result = await expireTrials(deps);
        expect(tenantStatus()).toBe("paused");
        expect(result).toEqual(expect.objectContaining({ subscriptionsCancelled: 1, tenantsFrozen: 1 }));
        expect(deps.sendEmails).toHaveBeenCalledTimes(1);
    });

    it.each(["inactive", "active"])("billing off: the %s workspace is untouched, no email, not counted", async (status) => {
        const { db, deps, tenantStatus, tenantWrites } = setup(BILLING_OFF, status, [expiredTrial()]);
        const result = await expireTrials(deps);
        expect(tenantStatus()).toBe(status);
        expect(tenantWrites()).toBe(0);
        expect(result).toEqual(expect.objectContaining({ subscriptionsCancelled: 0, tenantsFrozen: 0, warningsSent: 0 }));
        expect(deps.sendEmails).not.toHaveBeenCalled();
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
    });

    it("billing off: no trial warning email either", async () => {
        const warning = makeSub({ planId: FREE_PLAN, price: 0, meta: { trial: { isTrial: true, endDate: daysFromNow(1) } } });
        const { deps } = setup(BILLING_OFF, "active", [warning]);
        expect((await expireTrials(deps)).warningsSent).toBe(0);
        expect(deps.sendEmails).not.toHaveBeenCalled();
    });

    it.each([
        ["already processed", { expiredAt: daysFromNow(-2), endDate: daysFromNow(-3) }],
        ["not due yet", { endDate: daysFromNow(30) }],
        ["warning due", { endDate: daysFromNow(1) }],
        ["expired", { startDate: daysFromNow(-15), endDate: daysFromNow(-1) }],
    ])("an orphaned trial (%s, tenant populate null) does not abort the sweep", async (_label, trial) => {
        const ORPHAN = "0000000000000000000000b2";
        const orphan = makeSub({ _id: ORPHAN, parent_id: null, meta: { trial: { isTrial: true, ...trial } } });
        const { db, deps, tenantStatus } = setup(BILLING_ON, "active", [orphan, expiredTrial()]);
        const result = await expireTrials(deps);
        expect(result).toEqual(expect.objectContaining({ success: true, subscriptionsCancelled: 1, tenantsFrozen: 1, warningsSent: 0 }));
        expect(tenantStatus()).toBe("paused");
        expect(deps.sendEmails).toHaveBeenCalledTimes(1);
        expect(db.find("subscriptions", ORPHAN)!.status).toBe("active");
        expect(db.updateItemFromDb).not.toHaveBeenCalledWith(expect.objectContaining({ category: "subscriptions", id: ORPHAN }));
    });

    it("without the predicate every workspace is billed as today", async () => {
        const { deps, tenantStatus } = setup(BILLING_OFF, "active", [expiredTrial()], { predicate: false });
        await expireTrials(deps);
        expect(tenantStatus()).toBe("paused");
    });
});

describe("cancelExpiredSubscriptions", () => {
    it("billing on: an ended subscription pauses the active workspace", async () => {
        const { deps, tenantStatus } = setup(BILLING_ON, "active", [endedSubscription()]);
        await cancelExpiredSubscriptions(deps);
        expect(tenantStatus()).toBe("paused");
    });

    it("billing off: the active workspace stays active, no lapse email", async () => {
        const { deps, tenantStatus, tenantWrites } = setup(BILLING_OFF, "active", [endedSubscription()]);
        await cancelExpiredSubscriptions(deps);
        expect(tenantStatus()).toBe("active");
        expect(tenantWrites()).toBe(0);
        expect(deps.sendEmails).not.toHaveBeenCalled();
        expect(deps.secureBroadcast).not.toHaveBeenCalledWith(expect.objectContaining({ category: "tenants" }));
    });
});

describe("sweepUnpaidActiveSubscriptions (enforce)", () => {
    beforeEach(() => vi.stubEnv("SUBSCRIPTION_UNPAID_SWEEP", "enforce"));

    it("billing on: pauses the active workspace, emails and audits as today", async () => {
        const { db, deps, tenantStatus } = setup(BILLING_ON, "active", [unpaidSubscription()]);
        await sweepUnpaidActiveSubscriptions(deps);
        expect(tenantStatus()).toBe("paused");
        expect(deps.sendEmails).toHaveBeenCalledTimes(1);
        expect(db.tables.auditLogs).toEqual([expect.objectContaining({ after: expect.objectContaining({ tenantStatus: "paused" }) })]);
    });

    it("billing off: the active workspace stays active, no read-only email, no lapse audit", async () => {
        const { db, deps, tenantStatus, tenantWrites } = setup(BILLING_OFF, "active", [unpaidSubscription()]);
        await sweepUnpaidActiveSubscriptions(deps);
        expect(tenantStatus()).toBe("active");
        expect(tenantWrites()).toBe(0);
        expect(deps.sendEmails).not.toHaveBeenCalled();
        expect(db.tables.auditLogs ?? []).toEqual([]);
    });
});

describe("activateScheduledSubscriptions: a due paid plan (checkout required)", () => {
    it("billing on: pauses the workspace and emails the bill-to as today", async () => {
        const { deps, tenantStatus } = setup(BILLING_ON, "active", [dueScheduledPaidPlan()]);
        await activateScheduledSubscriptions(deps);
        expect(tenantStatus()).toBe("paused");
        expect(deps.sendEmails).toHaveBeenCalledTimes(1);
    });

    it("billing off: the workspace stays active and no read-only email is sent", async () => {
        const { deps, tenantStatus } = setup(BILLING_OFF, "active", [dueScheduledPaidPlan()]);
        await activateScheduledSubscriptions(deps);
        expect(tenantStatus()).toBe("active");
        expect(deps.sendEmails).not.toHaveBeenCalled();
    });
});

describe("provider webhooks on an old platform subscription", () => {
    let seq = 0;
    const event = (type: CanonicalPaymentEvent["type"]): CanonicalPaymentEvent => ({
        type, tenantId: SYSTEM, providerEventId: `evt-${++seq}`, providerSubscriptionId: "PROV-SUB", raw: {}, occurredAt: new Date().toISOString(),
    });

    it.each(["subscription.expired", "subscription.payment_failed"] as const)("billing on: %s pauses the workspace as today", async (type) => {
        vi.stubEnv("SUBSCRIPTION_UNPAID_GRACE_DAYS", "0");
        const { deps, tenantStatus } = setup(BILLING_ON, "active", [makeSub()]);
        await dispatchWebhookEvent(event(type), deps, "paypal");
        expect(tenantStatus()).toBe("paused");
    });

    it.each(["subscription.expired", "subscription.payment_failed"] as const)("billing off: %s leaves the workspace active, no email", async (type) => {
        vi.stubEnv("SUBSCRIPTION_UNPAID_GRACE_DAYS", "0");
        const { deps, tenantStatus, tenantWrites } = setup(BILLING_OFF, "active", [makeSub()]);
        await dispatchWebhookEvent(event(type), deps, "paypal");
        expect(tenantStatus()).toBe("active");
        expect(tenantWrites()).toBe(0);
        expect(deps.sendEmails).not.toHaveBeenCalled();
    });
});

describe("a paused workspace", () => {
    it("billing on: a paid plan unpauses it", async () => {
        const { deps, tenantStatus } = setup(BILLING_ON, "paused", []);
        await updateTenantStatusFromPlan({ planId: PAID_PLAN, tenantId: TENANT, models: {} }, deps);
        expect(tenantStatus()).toBe("active");
    });

    it("billing off: a paid plan leaves it paused (C02's guard keeps it writable)", async () => {
        const { deps, tenantStatus, tenantWrites } = setup(BILLING_OFF, "paused", []);
        const result = await updateTenantStatusFromPlan({ planId: PAID_PLAN, tenantId: TENANT, models: {} }, deps);
        expect(result.updated).toBe(false);
        expect(tenantStatus()).toBe("paused");
        expect(tenantWrites()).toBe(0);
    });

    it.each([
        ["expireTrials", expiredTrial, expireTrials],
        ["cancelExpiredSubscriptions", endedSubscription, cancelExpiredSubscriptions],
        ["sweepUnpaidActiveSubscriptions", unpaidSubscription, sweepUnpaidActiveSubscriptions],
        ["activateScheduledSubscriptions", dueScheduledPaidPlan, activateScheduledSubscriptions],
    ] as const)("billing off: %s leaves it paused with no tenant write", async (_label, subscription, job) => {
        vi.stubEnv("SUBSCRIPTION_UNPAID_SWEEP", "enforce");
        const { deps, tenantStatus, tenantWrites } = setup(BILLING_OFF, "paused", [subscription()]);
        await job(deps);
        expect(tenantStatus()).toBe("paused");
        expect(tenantWrites()).toBe(0);
    });
});

describe("a billing-off workspace with no subscription", () => {
    it.each([
        ["expireTrials", expireTrials],
        ["cancelExpiredSubscriptions", cancelExpiredSubscriptions],
        ["sweepUnpaidActiveSubscriptions", sweepUnpaidActiveSubscriptions],
        ["activateScheduledSubscriptions", activateScheduledSubscriptions],
    ] as const)("%s processes nothing and does not throw", async (_label, job) => {
        const { deps, tenantStatus, tenantWrites } = setup(BILLING_OFF, "active", []);
        await expect(job(deps)).resolves.toBeDefined();
        expect(tenantStatus()).toBe("active");
        expect(tenantWrites()).toBe(0);
        expect(deps.sendEmails).not.toHaveBeenCalled();
    });
});

describe("updateTenantStatusFromPlan", () => {
    it("billing off: reports no update, writes and broadcasts nothing", async () => {
        const { deps, tenantWrites } = setup(BILLING_OFF, "active", []);
        const result = await updateTenantStatusFromPlan({ planId: null, tenantId: TENANT, models: {} }, deps);
        expect(result).toEqual({ updated: false, newStatus: null, previousStatus: "active", billingOff: true });
        expect(tenantWrites()).toBe(0);
        expect(deps.secureBroadcast).not.toHaveBeenCalled();
    });

    it("billing on: pauses as before", async () => {
        const { deps, tenantStatus } = setup(BILLING_ON, "active", []);
        const result = await updateTenantStatusFromPlan({ planId: null, tenantId: TENANT, models: {} }, deps);
        expect(result).toEqual({ updated: true, newStatus: "paused", previousStatus: "active" });
        expect(tenantStatus()).toBe("paused");
    });
});
