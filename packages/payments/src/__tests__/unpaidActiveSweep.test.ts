/**
 * Unpaid-active backstop sweep: report mode writes nothing; enforce mode
 * suspends + pauses only real candidates, never a renewal late within grace,
 * a manually renewed / comped / trial / free subscription, or one with a
 * verified payment covering the period. A later covering payment reactivates.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    findUnpaidActiveSubscriptions,
    resolveUnpaidGraceDays,
    resolveUnpaidSweepMode,
    sweepUnpaidActiveSubscriptions,
} from "../helpers/unpaidActiveSweep";
import { dispatchWebhookEvent } from "../helpers/webhookDispatcher";
import { createMemoryDb, type MemoryTables, type Row } from "./memoryDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const FREE_PLAN = "0000000000000000000000e0";
const PAID_PLAN = "0000000000000000000000e1";
const SUB = "0000000000000000000000b1";
const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

function makeSub(overrides: Row = {}): Row {
    return {
        _id: SUB,
        tenantId: SYSTEM,
        parentModel: "Tenant",
        parent_id: TENANT,
        billingAccountCustomerId: TENANT,
        planId: PAID_PLAN,
        planName: "Pro",
        price: 20,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        billToDisplay: { name: "Owner", email: "owner@acme.test" },
        status: "active",
        currentPeriodStart: daysFromNow(-35),
        currentPeriodEnd: daysFromNow(-5),
        cancelAt: null,
        meta: {},
        ...overrides,
    };
}

function setup(tables: MemoryTables) {
    const db = createMemoryDb({ tenants: [{ _id: TENANT, name: "Acme", slug: "acme", status: "active" }], ...tables });
    const deps = {
        getDataFromDb: db.getDataFromDb,
        updateItemFromDb: db.updateItemFromDb,
        addItemToDb: db.addItemToDb,
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        sendEmails: vi.fn().mockResolvedValue(undefined),
        models: {},
        systemTenantId: SYSTEM,
    };
    return { db, deps };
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

describe("env parsing", () => {
    it("defaults to report mode and 3 grace days", () => {
        expect(resolveUnpaidSweepMode(undefined)).toBe("report");
        expect(resolveUnpaidSweepMode("anything")).toBe("report");
        expect(resolveUnpaidSweepMode(" Enforce ")).toBe("enforce");
        expect(resolveUnpaidGraceDays(undefined)).toBe(3);
        expect(resolveUnpaidGraceDays("7")).toBe(7);
        expect(resolveUnpaidGraceDays("-1")).toBe(3);
        expect(resolveUnpaidGraceDays("abc")).toBe(3);
    });
});

describe("findUnpaidActiveSubscriptions — candidates", () => {
    async function candidates(sub: Row, extra: MemoryTables = {}) {
        const { deps } = setup({ subscriptions: [sub], ...extra });
        return findUnpaidActiveSubscriptions({ ...deps, graceDays: 3 });
    }

    it("flags an active paid subscription past period end + grace with no payment", async () => {
        expect(await candidates(makeSub())).toHaveLength(1);
    });

    it("skips a renewal that is merely late within the grace period", async () => {
        expect(await candidates(makeSub({ currentPeriodEnd: daysFromNow(-2) }))).toHaveLength(0);
    });

    it("skips a renewed subscription (provider or manual mark-paid advanced the period)", async () => {
        expect(await candidates(makeSub({ currentPeriodEnd: daysFromNow(25) }))).toHaveLength(0);
    });

    it("skips comps, trials, free plans, unlimited plans and a due cancelAt", async () => {
        expect(await candidates(makeSub({ meta: { compedBy: { until: daysFromNow(10) } } }))).toHaveLength(0);
        expect(await candidates(makeSub({ meta: { trial: { isTrial: true } } }))).toHaveLength(0);
        expect(await candidates(makeSub({ price: 0, planId: FREE_PLAN }))).toHaveLength(0);
        expect(await candidates(makeSub({ interval: "unlimited" }))).toHaveLength(0);
        expect(await candidates(makeSub({ cancelAt: daysFromNow(-1) }))).toHaveLength(0);
    });

    it("skips one with a verified paid platform invoice covering a period after the threshold", async () => {
        const invoice = {
            _id: "0000000000000000000000c1", tenantId: SYSTEM, kind: "recurring", subscriptionId: SUB, parentModel: "Subscription", parent_id: SUB,
            payerCustomerId: TENANT, amountDue: 20, currency: "USD", provider: "paypal", status: "paid", transactions: ["0000000000000000000000d1"],
            periodStart: daysFromNow(-5), periodEnd: daysFromNow(25),
        };
        const tx = { _id: "0000000000000000000000d1", tenantId: SYSTEM, invoiceId: invoice._id, transactionId: "SALE-1", provider: "paypal", amount: 20, currency: "USD", status: "paid" };
        expect(await candidates(makeSub(), { invoices: [invoice], transactions: [tx] })).toHaveLength(0);
        // An old invoice (its period already ended) does not cover it.
        const old = { ...invoice, periodEnd: daysFromNow(-5) };
        expect(await candidates(makeSub(), { invoices: [old], transactions: [tx] })).toHaveLength(1);
    });
});

describe("sweepUnpaidActiveSubscriptions", () => {
    it("report mode (default) writes nothing", async () => {
        const { db, deps } = setup({ subscriptions: [makeSub()] });

        const result = await sweepUnpaidActiveSubscriptions(deps);

        expect(result).toEqual(expect.objectContaining({ mode: "report", candidates: 1, lapsed: 0 }));
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
        expect(deps.sendEmails).not.toHaveBeenCalled();
    });

    it("enforce mode suspends, pauses the tenant, emails and audits; a second run is a no-op", async () => {
        vi.stubEnv("SUBSCRIPTION_UNPAID_SWEEP", "enforce");
        const { db, deps } = setup({ subscriptions: [makeSub()] });

        const first = await sweepUnpaidActiveSubscriptions(deps);
        const second = await sweepUnpaidActiveSubscriptions(deps);

        expect(first.lapsed).toBe(1);
        expect(second.candidates).toBe(0);
        const sub = db.find("subscriptions", SUB)!;
        expect(sub.status).toBe("suspended");
        expect(sub.meta).toEqual(expect.objectContaining({ unpaidLapse: expect.any(Object) }));
        expect(db.find("tenants", TENANT)!.status).toBe("paused");
        expect(deps.sendEmails).toHaveBeenCalledTimes(1);
        expect(db.tables.auditLogs).toEqual([
            expect.objectContaining({ action: "billing.subscription.unpaid_lapse", targetId: SUB, actorRole: "system" }),
        ]);
    });

    it("a renewal landing between read and write wins (compare-and-set on the period)", async () => {
        vi.stubEnv("SUBSCRIPTION_UNPAID_SWEEP", "enforce");
        const { db, deps } = setup({ subscriptions: [makeSub()] });
        const read = deps.getDataFromDb.getMockImplementation()!;
        deps.getDataFromDb.mockImplementation(async (query) => {
            const rows = await read(query);
            if (query.category === "subscriptions") db.find("subscriptions", SUB)!.currentPeriodEnd = daysFromNow(25);
            return rows;
        });

        const result = await sweepUnpaidActiveSubscriptions(deps);

        expect(result.lapsed).toBe(0);
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(db.find("tenants", TENANT)!.status).toBe("active");
    });

    it("a covering payment after the lapse reactivates the subscription and unfreezes the tenant", async () => {
        vi.stubEnv("SUBSCRIPTION_UNPAID_SWEEP", "enforce");
        const { db, deps } = setup({
            subscriptions: [makeSub()],
            checkoutSessions: [{ _id: "0000000000000000000000c0", tenantId: SYSTEM, targetModel: "Subscription", targetId: SUB, providerSessionId: "I-1", provider: "paypal", status: "approved" }],
        });
        await sweepUnpaidActiveSubscriptions(deps);

        await dispatchWebhookEvent(
            { type: "subscription.payment_completed", tenantId: SYSTEM, providerEventId: "evt-late", providerSubscriptionId: "I-1", amount: 20, currency: "USD", captureId: "SALE-LATE", raw: {} },
            deps,
            "paypal",
        );

        const sub = db.find("subscriptions", SUB)!;
        expect(sub.status).toBe("active");
        expect((sub.currentPeriodEnd as Date).getTime()).toBeGreaterThan(Date.now());
        expect(db.find("tenants", TENANT)!.status).toBe("active");
    });

    // Regression: reactivation wrote `meta.unpaidLapse: null`; the next lapse's
    // `$set meta.unpaidLapse.at` then failed in Mongo on every run.
    it("lapse -> pay late -> lapse again suspends the row a second time", async () => {
        vi.stubEnv("SUBSCRIPTION_UNPAID_SWEEP", "enforce");
        const { db, deps } = setup({
            subscriptions: [makeSub()],
            checkoutSessions: [{ _id: "0000000000000000000000c0", tenantId: SYSTEM, targetModel: "Subscription", targetId: SUB, providerSessionId: "I-1", provider: "paypal", status: "approved" }],
        });
        await sweepUnpaidActiveSubscriptions(deps);
        await dispatchWebhookEvent(
            { type: "subscription.payment_completed", tenantId: SYSTEM, providerEventId: "evt-late", providerSubscriptionId: "I-1", amount: 20, currency: "USD", captureId: "SALE-LATE", raw: {} },
            deps,
            "paypal",
        );
        const renewedEnd = db.find("subscriptions", SUB)!.currentPeriodEnd as Date;
        expect(db.find("subscriptions", SUB)!.meta).not.toHaveProperty("unpaidLapse");

        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(renewedEnd.getTime() + 10 * DAY));
        try {
            const result = await sweepUnpaidActiveSubscriptions(deps);
            expect(result).toEqual(expect.objectContaining({ failed: 0 }));
        } finally {
            vi.useRealTimers();
        }

        const sub = db.find("subscriptions", SUB)!;
        expect(sub.status).toBe("suspended");
        expect(sub.meta).toEqual(expect.objectContaining({ unpaidLapse: expect.objectContaining({ periodEnd: renewedEnd }) }));
        expect(db.find("tenants", TENANT)!.status).toBe("paused");
    });
});
