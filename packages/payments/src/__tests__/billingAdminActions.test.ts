/**
 * Audited operator billing actions (SYSTEM owner only). DI mocks over a tiny
 * in-memory store: `addItemsWithTransaction` applies every operation or none,
 * and an update whose compare-and-set filter matches nothing aborts the batch
 * (like the real transaction helper).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    compPlatformSubscription,
    cancelPlatformSubscription,
    markPlatformInvoicePaid,
    voidPlatformInvoice,
    refundPlatformInvoice,
    reactivateTenant,
    runBillingAdminAction,
} from "../helpers/billingAdminActions";
import { getTenantBillingOverview } from "../helpers/billingAdminReads";
import { hasVerifiedPlatformPayment } from "../helpers/platformPaymentVerification";
import { activatePaidSubscriptions } from "../helpers/subscriptionLifecycle";
import type { BillingOperator } from "../helpers/billingAdminCore";
import {
    isRecord,
    type AddItemsWithTransaction,
    type DbFilter,
    type InvoiceDoc,
    type SubscriptionDoc,
    type TenantDoc,
    type UpdateItemFromDb,
} from "../documents";
import { mockGetDataFromDb } from "./fakeDb";
import { applyMongoUpdate } from "./memoryDb";
import { calculatePeriodEnd } from "../helpers/periods";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));
vi.mock("@moix197/server-helpers", () => ({
    resolveRecipients: vi.fn().mockResolvedValue([]),
    getUserDisplay: vi.fn().mockResolvedValue({ name: "T", email: "t@t.com" }),
}));

const SYSTEM = "64b000000000000000000009";
const TENANT = "64b0000000000000000000aa";
const SUB_ID = "64b0000000000000000000b1";
const INV_ID = "64b0000000000000000000c1";
const NOW = new Date("2026-12-07T12:00:00Z");
const FUTURE = "2027-03-01T00:00:00.000Z";

type Row = Record<string, unknown>;
type Db = Record<string, Row[]>;

// ---------- fixtures ----------

function makeOperator(overrides: Partial<BillingOperator> = {}): BillingOperator {
    return {
        userId: "64b0000000000000000000e1",
        userTenantId: "64b0000000000000000000e2",
        systemRole: "owner",
        membershipRole: "owner",
        membershipTenantId: SYSTEM,
        ...overrides,
    };
}

const systemUser = () => makeOperator({ systemRole: "user", membershipRole: "user" });
const tenantOwner = () => makeOperator({ systemRole: "user", membershipRole: "owner", membershipTenantId: TENANT });
const ownerUserInOtherTenant = () => makeOperator({ membershipTenantId: TENANT });

function makeSubscription(overrides: Partial<SubscriptionDoc> = {}): SubscriptionDoc & Row {
    return {
        _id: SUB_ID,
        tenantId: SYSTEM,
        parentModel: "Tenant",
        parent_id: TENANT,
        billingAccountCustomerId: TENANT,
        planId: "64b0000000000000000000f1",
        price: 20,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        status: "pending_activation",
        meta: {},
        ...overrides,
    };
}

function makeInvoice(overrides: Partial<InvoiceDoc> = {}): InvoiceDoc & Row {
    return {
        _id: INV_ID,
        tenantId: SYSTEM,
        kind: "recurring",
        parentModel: "Subscription",
        parent_id: SUB_ID,
        subscriptionId: SUB_ID,
        payerCustomerId: TENANT,
        billToEmail: "billing@tenant.test",
        amountDue: 20,
        currency: "USD",
        provider: "paypal",
        status: "pending",
        transactions: [],
        ...overrides,
    };
}

/** The pending renewal invoice of the period starting at `periodStart` (a suspended row's unpaid renewal). */
function renewalInvoiceFor(periodStart: Date): InvoiceDoc & Row {
    return makeInvoice({ periodStart, periodEnd: new Date(periodStart.getTime() + 30 * 24 * 60 * 60 * 1000) });
}

function makeTenant(overrides: Partial<TenantDoc> = {}): TenantDoc & Row {
    return { _id: TENANT, name: "Studio", industry: "weddings", status: "paused", ...overrides };
}

/** Value at a nested path of a fixture row (undefined when a segment is missing). */
function pathOf(row: unknown, ...keys: string[]): unknown {
    return keys.reduce<unknown>((acc, key) => (isRecord(acc) ? acc[key] : undefined), row);
}

// ---------- in-memory db ----------

function matches(row: Row, filter: DbFilter): boolean {
    return Object.entries(filter).every(([key, cond]) => {
        if (key === "$or") return Array.isArray(cond) && cond.some((f) => isRecord(f) && matches(row, f));
        const value = row[key];
        if (isRecord(cond) && Array.isArray(cond.$in)) {
            return cond.$in.some((c) => String(c) === String(value));
        }
        if (isRecord(cond) && "$ne" in cond) return String(value) !== String(cond.$ne);
        return value !== undefined && String(value) === String(cond);
    });
}

let idCounter = 0;
const provider = {
    cancelSubscription: vi.fn(),
    getSubscriptionDetails: vi.fn(),
};
const MA_ID = "64b0000000000000000000d9";

/** The subscription was bought through PayPal: approved session + SYSTEM merchant account. */
function withProviderSubscription(db: Db): Db {
    db.checkoutSessions = [
        {
            tenantId: SYSTEM,
            targetModel: "Subscription",
            targetId: SUB_ID,
            status: "approved",
            provider: "paypal",
            providerSessionId: "I-PAYPAL-SUB",
            merchantAccountId: MA_ID,
        },
    ];
    db.merchantAccounts = [{ _id: MA_ID, tenantId: SYSTEM, provider: "paypal" }];
    return db;
}
function makeDeps(db: Db) {
    const getDataFromDb = mockGetDataFromDb(async ({ category, data }) =>
        (db[category] ?? []).filter((row) => matches(row, data)),
    );
    const addItemsWithTransaction = vi.fn<AddItemsWithTransaction>(async ({ operations }) => {
        const targets = operations.map((op) => {
            if (op.type !== "update") return null;
            const row = (db[op.category] ?? []).find((r) => matches(r, op.filter));
            if (!row) throw new Error(`Transaction failed: Failed to update document in ${op.category}`);
            return row;
        });
        operations.forEach((op, i) => {
            const target = targets[i];
            if (op.type === "update") {
                if (target) applyMongoUpdate(target, op.update, op.rawUpdate);
            } else (db[op.category] = db[op.category] ?? []).push({ ...op.data });
        });
        return [];
    });
    return {
        getDataFromDb,
        addItemsWithTransaction,
        generateId: () => (++idCounter).toString(16).padStart(24, "0"),
        initializePaymentProvider: vi.fn(() => provider),
        updateItemFromDb: vi.fn<UpdateItemFromDb>(async ({ category, id, data, filterValues }) => {
            const row = (db[category] ?? []).find((r) => matches(r, { ...(filterValues ?? {}), _id: id }));
            if (!row) return { matchedCount: 0, modifiedCount: 0 };
            applyMongoUpdate(row, data);
            return { matchedCount: 1, modifiedCount: 1 };
        }),
        secureBroadcast: vi.fn(),
        models: {},
        systemTenantId: SYSTEM,
        now: () => NOW,
    };
}

function seed(): Db {
    return {
        subscriptions: [makeSubscription()],
        invoices: [makeInvoice()],
        tenants: [makeTenant()],
        transactions: [],
        auditLogs: [],
    };
}

const REASON = "Customer paid by bank transfer, ticket #123";

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    provider.cancelSubscription.mockReset().mockResolvedValue(undefined);
    provider.getSubscriptionDetails.mockReset().mockResolvedValue({ status: "ACTIVE" });
});

// ---------- authorization / input (shared across actions) ----------

const ACTION_CASES: Array<[string, Row]> = [
    ["comp-subscription", { subscriptionId: SUB_ID, expectedStatus: "pending_activation", periodEnd: FUTURE }],
    ["cancel-subscription", { subscriptionId: SUB_ID, expectedStatus: "pending_activation" }],
    ["mark-invoice-paid", { invoiceId: INV_ID, expectedStatus: "pending", amount: 20, currency: "USD", externalReference: "BANK-1" }],
    ["void-invoice", { invoiceId: INV_ID, expectedStatus: "pending" }],
    ["refund-invoice", { invoiceId: INV_ID, expectedStatus: "paid" }],
    ["reactivate-tenant", { tenantId: TENANT, expectedStatus: "paused" }],
];

describe.each(ACTION_CASES)("%s: guards", (action, input) => {
    it.each([
        ["a non-owner system user", systemUser()],
        ["the owner of a normal tenant", tenantOwner()],
        ["a users-level owner without a SYSTEM membership", ownerUserInOtherTenant()],
        ["no operator", undefined as unknown as BillingOperator],
    ])("rejects %s without reading or writing", async (_label, operator) => {
        const deps = makeDeps(seed());
        await expect(runBillingAdminAction(action, { ...input, reason: REASON }, operator, deps)).rejects.toThrow(
            "Only a system owner can run billing actions.",
        );
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it.each([undefined, "", "   "])("rejects reason %j with no write and no audit", async (reason) => {
        const db = seed();
        const deps = makeDeps(db);
        await expect(runBillingAdminAction(action, { ...input, reason }, makeOperator(), deps)).rejects.toThrow(/reason/);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(db.auditLogs).toEqual([]);
    });

    it("rejects a non-ObjectId target id", async () => {
        const deps = makeDeps(seed());
        const bad = Object.fromEntries(
            Object.entries(input).map(([k, v]) => [k, /Id$/.test(k) ? { $ne: null } : v]),
        );
        await expect(runBillingAdminAction(action, { ...bad, reason: REASON }, makeOperator(), deps)).rejects.toThrow(
            /valid id/,
        );
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
    });
});

describe("runBillingAdminAction", () => {
    it("rejects an unknown action", async () => {
        const deps = makeDeps(seed());
        await expect(runBillingAdminAction("__proto__", { reason: REASON }, makeOperator(), deps)).rejects.toThrow(
            "Unknown billing action.",
        );
    });
});

// ---------- 1. comp ----------

describe("compPlatformSubscription", () => {
    const input = { subscriptionId: SUB_ID, expectedStatus: "pending_activation", periodEnd: FUTURE, reason: REASON };

    it("activates the subscription and writes the audit in the same transaction", async () => {
        const db = seed();
        const deps = makeDeps(db);
        const result = await compPlatformSubscription(input, makeOperator(), deps);

        expect(result).toEqual(expect.objectContaining({ applied: true, status: "active" }));
        expect(deps.addItemsWithTransaction).toHaveBeenCalledTimes(1);
        const { operations } = deps.addItemsWithTransaction.mock.calls[0]![0];
        expect(operations.map((o) => `${o.type}:${o.category}`)).toEqual([
            "update:subscriptions",
            "insert:auditLogs",
        ]);
        expect(operations[0]).toEqual(
            expect.objectContaining({ filter: { tenantId: SYSTEM, _id: SUB_ID, status: "pending_activation" } }),
        );

        const sub = db.subscriptions![0]!;
        expect(sub.status).toBe("active");
        expect(sub.currentPeriodEnd).toEqual(new Date(FUTURE));
        expect(sub.currentPeriodStart).toEqual(NOW);
        expect(pathOf(sub, "meta", "compedBy")).toEqual(
            expect.objectContaining({ userId: makeOperator().userId, auditLogId: result.auditLogIds[0] }),
        );
        expect(db.auditLogs).toEqual([
            expect.objectContaining({
                _id: result.auditLogIds[0],
                tenantId: SYSTEM,
                action: "billing.subscription.comp",
                targetModel: "Subscription",
                targetId: SUB_ID,
                targetTenantId: TENANT,
                actorRole: "owner",
                reason: REASON,
                before: expect.objectContaining({ status: "pending_activation" }),
                after: expect.objectContaining({ status: "active" }),
            }),
        ]);
    });

    it("unpauses the billed tenant after the comp commits", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = seed();
        const deps = makeDeps(db);
        await compPlatformSubscription(input, makeOperator(), deps);
        expect(db.tenants![0]!.status).toBe("active");
        expect(deps.secureBroadcast).toHaveBeenCalledWith(expect.objectContaining({ category: "tenants", itemId: TENANT }));
        vi.unstubAllEnvs();
    });

    it("a failed comp leaves the tenant paused", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = seed();
        const deps = makeDeps(db);
        deps.addItemsWithTransaction.mockRejectedValueOnce(new Error("Transaction failed"));
        await expect(compPlatformSubscription(input, makeOperator(), deps)).rejects.toThrow("Transaction failed");
        expect(db.tenants![0]!.status).toBe("paused");
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
        vi.unstubAllEnvs();
    });

    // Regression: a paid renewal leaves `meta.compedBy: null`; a nested
    // `$set meta.compedBy.userId` under null fails in Mongo.
    it("comps a subscription whose comp marker a renewal cleared to null", async () => {
        const db = seed();
        db.subscriptions![0] = makeSubscription({ status: "active", meta: { compedBy: null } });
        const deps = makeDeps(db);
        const result = await compPlatformSubscription({ ...input, expectedStatus: "active" }, makeOperator(), deps);
        expect(result.applied).toBe(true);
        expect(pathOf(db.subscriptions![0], "meta", "compedBy")).toEqual(
            expect.objectContaining({ userId: makeOperator().userId, until: new Date(FUTURE) }),
        );
    });

    it("extends an active trial and moves its trial end to the comp end", async () => {
        const db = seed();
        db.subscriptions![0] = makeSubscription({
            status: "active",
            currentPeriodStart: new Date("2026-11-01"),
            meta: { trial: { isTrial: true, endDate: new Date("2026-12-01") } },
        });
        await compPlatformSubscription({ ...input, expectedStatus: "active" }, makeOperator(), makeDeps(db));
        const sub = db.subscriptions![0];
        expect(sub.currentPeriodStart).toEqual(new Date("2026-11-01"));
        expect(pathOf(sub, "meta", "trial")).toEqual(expect.objectContaining({ isTrial: true, endDate: new Date(FUTURE), expiredAt: null }));
    });

    it("is a no-op when the subscription is not in the expected status (double submit)", async () => {
        const db = seed();
        const deps = makeDeps(db);
        await compPlatformSubscription(input, makeOperator(), deps);
        const second = await compPlatformSubscription(input, makeOperator(), deps);
        expect(second).toEqual(expect.objectContaining({ applied: false, status: "active", auditLogIds: [] }));
        expect(deps.addItemsWithTransaction).toHaveBeenCalledTimes(1);
        expect(db.auditLogs).toHaveLength(1);
    });

    it("rejects a past period end", async () => {
        const deps = makeDeps(seed());
        await expect(
            compPlatformSubscription({ ...input, periodEnd: "2020-01-01" }, makeOperator(), deps),
        ).rejects.toThrow(/future/);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("only finds subscriptions pinned to the SYSTEM tenant", async () => {
        const db = seed();
        db.subscriptions![0] = makeSubscription({ tenantId: TENANT });
        const deps = makeDeps(db);
        await expect(compPlatformSubscription(input, makeOperator(), deps)).rejects.toThrow(/not found/);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("writes nothing (no audit) when the compare-and-set loses a race", async () => {
        const db = seed();
        const deps = makeDeps(db);
        // Read sees the expected status, but the row changes before the write.
        deps.getDataFromDb.mockImplementationOnce(async () => [makeSubscription()]);
        db.subscriptions![0]!.status = "cancelled";
        await expect(compPlatformSubscription(input, makeOperator(), deps)).rejects.toThrow(/Transaction failed/);
        expect(db.subscriptions![0]!.status).toBe("cancelled");
        expect(db.auditLogs).toEqual([]);
    });
});

// ---------- 2. manual mark-paid + activation ----------

describe("markPlatformInvoicePaid", () => {
    const input = {
        invoiceId: INV_ID,
        expectedStatus: "pending",
        amount: 20,
        currency: "usd",
        externalReference: "BANK-REF-77",
        reason: REASON,
    };

    it("marks the invoice paid and records an audited manual transaction atomically", async () => {
        const db = seed();
        const deps = makeDeps(db);
        const result = await markPlatformInvoicePaid(input, makeOperator(), deps);

        expect(result).toEqual(expect.objectContaining({ applied: true, status: "paid" }));
        const { operations } = deps.addItemsWithTransaction.mock.calls[0]![0];
        expect(operations.map((o) => `${o.type}:${o.category}`)).toEqual([
            "update:invoices",
            "insert:transactions",
            "insert:auditLogs",
        ]);
        const [tx] = db.transactions!;
        const [audit] = db.auditLogs!;
        expect(tx).toEqual(
            expect.objectContaining({
                tenantId: SYSTEM,
                provider: "manual",
                status: "paid",
                amount: 20,
                currency: "USD",
                invoiceId: INV_ID,
                transactionId: `manual:${audit!._id}`,
                meta: expect.objectContaining({ auditLogId: audit!._id, externalReference: "BANK-REF-77" }),
            }),
        );
        expect(audit!.after).toEqual(expect.objectContaining({ status: "paid", transactionId: tx!._id }));
        expect(db.invoices![0]).toEqual(expect.objectContaining({ status: "paid", transactions: [tx!._id] }));
    });

    it("is accepted by activation: the pending subscription activates", async () => {
        const db = seed();
        const deps = makeDeps(db);
        await markPlatformInvoicePaid(input, makeOperator(), deps);

        const lifecycleDeps = {
            getDataFromDb: deps.getDataFromDb,
            updateItemFromDb: vi.fn().mockResolvedValue({}),
            secureBroadcast: vi.fn().mockResolvedValue(undefined),
            initializePaymentProvider: vi.fn(),
            sendEmails: vi.fn(),
            models: {},
            systemTenantId: SYSTEM,
        };
        await activatePaidSubscriptions(lifecycleDeps);
        expect(lifecycleDeps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: SUB_ID,
                data: expect.objectContaining({ status: "active" }),
            }),
        );
    });

    it("pending_activation: the period is not advanced here (activation job does it)", async () => {
        const db = seed();
        const deps = makeDeps(db);
        await markPlatformInvoicePaid(input, makeOperator(), deps);
        const { operations } = deps.addItemsWithTransaction.mock.calls[0]![0];
        expect(operations.some((o) => o.category === "subscriptions")).toBe(false);
        expect(pathOf(db.auditLogs![0], "after", "subscriptionPeriodAdvanced")).toBe(false);
    });

    it("manual renewal of an active subscription advances the period once, like a provider renewal", async () => {
        const db = seed();
        const oldStart = new Date("2026-11-01T00:00:00Z");
        const oldEnd = new Date("2026-12-01T00:00:00Z");
        db.subscriptions![0] = makeSubscription({
            status: "active",
            currentPeriodStart: oldStart,
            currentPeriodEnd: oldEnd,
            meta: { compedBy: { until: new Date("2026-12-10T00:00:00Z") } },
        });
        const deps = makeDeps(db);
        await markPlatformInvoicePaid(input, makeOperator(), deps);

        const expectedEnd = calculatePeriodEnd("month", 1, NOW);
        expect(deps.addItemsWithTransaction).toHaveBeenCalledTimes(1);
        const { operations } = deps.addItemsWithTransaction.mock.calls[0]![0];
        expect(operations.find((o) => o.category === "subscriptions")).toEqual(
            expect.objectContaining({ filter: { tenantId: SYSTEM, _id: SUB_ID, status: "active" } }),
        );
        expect(db.subscriptions![0]).toEqual(
            expect.objectContaining({ currentPeriodStart: NOW, currentPeriodEnd: expectedEnd, lastBilledAt: NOW }),
        );
        expect(pathOf(db.subscriptions![0], "meta", "compedBy")).toBeNull();
        const subAudit = db.auditLogs!.find((a) => a.targetModel === "Subscription")!;
        expect(subAudit.before).toEqual(expect.objectContaining({ currentPeriodStart: oldStart, currentPeriodEnd: oldEnd }));
        expect(subAudit.after).toEqual(expect.objectContaining({ currentPeriodStart: NOW, currentPeriodEnd: expectedEnd }));
        expect(pathOf(db.auditLogs!.find((a) => a.targetModel === "Invoice"), "after", "subscriptionPeriodAdvanced")).toBe(true);

        // Same invoice again: no second advance.
        const again = await markPlatformInvoicePaid(input, makeOperator(), deps);
        expect(again.applied).toBe(false);
        expect(deps.addItemsWithTransaction).toHaveBeenCalledTimes(1);
        expect(db.subscriptions![0].currentPeriodEnd).toEqual(expectedEnd);
    });

    it("late payment of a sweep-suspended subscription advances, reactivates and unpauses", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = seed();
        db.subscriptions![0] = makeSubscription({
            status: "suspended",
            currentPeriodEnd: new Date("2026-11-01T00:00:00Z"),
            meta: { compedBy: null, unpaidLapse: { at: new Date("2026-11-05T00:00:00Z"), graceDays: 3 } },
        });
        db.invoices![0] = renewalInvoiceFor(new Date("2026-11-01T00:00:00Z"));
        const deps = makeDeps(db);
        await markPlatformInvoicePaid(input, makeOperator(), deps);

        const sub = db.subscriptions![0];
        expect(sub).toEqual(
            expect.objectContaining({ status: "active", currentPeriodStart: NOW, currentPeriodEnd: calculatePeriodEnd("month", 1, NOW) }),
        );
        expect(sub.meta).not.toHaveProperty("unpaidLapse");
        expect(db.tenants![0]!.status).toBe("active");
        const { operations } = deps.addItemsWithTransaction.mock.calls[0]![0];
        expect(operations.find((o) => o.category === "subscriptions")).toEqual(
            expect.objectContaining({ filter: { tenantId: SYSTEM, _id: SUB_ID, status: "suspended" } }),
        );
        expect(pathOf(db.auditLogs!.find((a) => a.targetModel === "Invoice"), "after", "subscriptionReactivated")).toBe(true);
        vi.unstubAllEnvs();
    });

    it("does not reactivate a suspended row while the tenant has another active subscription", async () => {
        const db = seed();
        db.subscriptions = [
            makeSubscription({ status: "suspended", meta: { unpaidLapse: { at: NOW } } }),
            makeSubscription({ _id: "64b0000000000000000000b2", status: "active" }),
        ];
        const deps = makeDeps(db);
        await markPlatformInvoicePaid(input, makeOperator(), deps);
        expect(db.subscriptions[0]!.status).toBe("suspended");
        expect(db.invoices![0]!.status).toBe("paid");
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    // A failed-charge / refund suspension now pauses the tenant too, so an
    // offline payment must restore it like a sweep lapse.
    it("late payment of a failure-suspended subscription (no unpaid lapse) reactivates and unpauses", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = seed();
        db.subscriptions![0] = makeSubscription({
            status: "suspended",
            currentPeriodEnd: new Date("2026-11-01T00:00:00Z"),
            meta: { pendingTenantSync: { at: NOW, reason: "payment_failed", notBefore: NOW } },
        });
        db.invoices![0] = renewalInvoiceFor(new Date("2026-11-01T00:00:00Z"));
        const deps = makeDeps(db);
        await markPlatformInvoicePaid(input, makeOperator(), deps);
        expect(db.subscriptions![0].status).toBe("active");
        expect(db.subscriptions![0].meta).not.toHaveProperty("pendingTenantSync");
        expect(db.tenants![0]!.status).toBe("active");
        expect(pathOf(db.auditLogs!.find((a) => a.targetModel === "Invoice"), "after", "subscriptionReactivated")).toBe(true);
        vi.unstubAllEnvs();
    });

    // Only the renewal the suspension is about reactivates: an old pending or
    // a proration invoice is recorded as paid and nothing else.
    it.each([
        ["an older period", () => makeInvoice({ periodStart: new Date("2026-09-01T00:00:00Z"), periodEnd: new Date("2026-10-01T00:00:00Z") })],
        ["a proration of the current period", () => makeInvoice({
            periodStart: new Date("2026-10-15T00:00:00Z"), periodEnd: new Date("2026-11-01T00:00:00Z"), meta: { chargeKind: "proration" },
        })],
        ["no billing period", () => makeInvoice()],
    ])("marking an invoice for %s paid records it without reactivating the suspended row", async (_label, invoice) => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = seed();
        db.subscriptions![0] = makeSubscription({
            status: "suspended",
            currentPeriodEnd: new Date("2026-11-01T00:00:00Z"),
            meta: { pendingTenantSync: { at: NOW, reason: "payment_failed", notBefore: NOW } },
        });
        db.invoices![0] = invoice();
        const deps = makeDeps(db);
        await markPlatformInvoicePaid(input, makeOperator(), deps);
        expect(db.invoices![0].status).toBe("paid");
        expect(db.subscriptions![0].status).toBe("suspended");
        expect(db.subscriptions![0].currentPeriodEnd).toEqual(new Date("2026-11-01T00:00:00Z"));
        expect(db.tenants![0]!.status).toBe("paused");
        expect(pathOf(db.auditLogs!.find((a) => a.targetModel === "Invoice"), "after", "subscriptionReactivated")).not.toBe(true);
        vi.unstubAllEnvs();
    });

    it("rejects an amount that doesn't cover the invoice, writing nothing", async () => {
        const db = seed();
        const deps = makeDeps(db);
        await expect(markPlatformInvoicePaid({ ...input, amount: 5 }, makeOperator(), deps)).rejects.toThrow(
            /does not cover/,
        );
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it.each([
        ["amount", { amount: "20" }],
        ["currency", { currency: "dollars" }],
        ["externalReference", { externalReference: " " }],
    ])("rejects an invalid %s", async (_field, overrides) => {
        const deps = makeDeps(seed());
        await expect(markPlatformInvoicePaid({ ...input, ...overrides }, makeOperator(), deps)).rejects.toThrow();
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("is a no-op on an already-paid invoice (double submit)", async () => {
        const db = seed();
        const deps = makeDeps(db);
        await markPlatformInvoicePaid(input, makeOperator(), deps);
        const second = await markPlatformInvoicePaid(input, makeOperator(), deps);
        expect(second.applied).toBe(false);
        expect(db.transactions).toHaveLength(1);
        expect(db.auditLogs).toHaveLength(1);
    });
});

describe("hasVerifiedPlatformPayment with manual transactions", () => {
    async function verify(db: Db) {
        const deps = makeDeps(db);
        return hasVerifiedPlatformPayment({
            subscription: makeSubscription(),
            systemTenantId: SYSTEM,
            getDataFromDb: deps.getDataFromDb,
            models: {},
        });
    }

    async function paidManually(): Promise<Db> {
        const db = seed();
        await markPlatformInvoicePaid(
            { invoiceId: INV_ID, expectedStatus: "pending", amount: 20, currency: "USD", externalReference: "R", reason: REASON },
            makeOperator(),
            makeDeps(db),
        );
        return db;
    }

    it("accepts a manual transaction created by the audited action", async () => {
        expect(await verify(await paidManually())).toBe(true);
    });

    it("rejects a hand-made manual transaction without an audit record", async () => {
        const db = await paidManually();
        db.auditLogs = [];
        expect(await verify(db)).toBe(false);
    });

    it("rejects a manual transaction pointing at an audit for another action or invoice", async () => {
        for (const tamper of [{ action: "billing.invoice.void" }, { targetId: "64b0000000000000000000c9" }, { tenantId: TENANT }]) {
            const db = await paidManually();
            Object.assign(db.auditLogs![0]!, tamper);
            expect(await verify(db), JSON.stringify(tamper)).toBe(false);
        }
    });

    it("rejects a manual transaction whose transactionId is not bound to its audit", async () => {
        const db = await paidManually();
        db.transactions![0]!.transactionId = "manual:forged";
        expect(await verify(db)).toBe(false);
    });
});

// ---------- 3. void / cancel ----------

describe("voidPlatformInvoice", () => {
    const input = { invoiceId: INV_ID, expectedStatus: "pending", reason: REASON };

    it("voids the invoice with an audit record", async () => {
        const db = seed();
        const result = await voidPlatformInvoice(input, makeOperator(), makeDeps(db));
        expect(result).toEqual(expect.objectContaining({ applied: true, status: "void" }));
        expect(db.invoices![0]!.status).toBe("void");
        expect(db.auditLogs).toEqual([
            expect.objectContaining({ action: "billing.invoice.void", before: { status: "pending" }, after: { status: "void" } }),
        ]);
    });

    it("is a no-op when the invoice status differs", async () => {
        const db = seed();
        const deps = makeDeps(db);
        const result = await voidPlatformInvoice({ ...input, expectedStatus: "unpaid" }, makeOperator(), deps);
        expect(result.applied).toBe(false);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("refuses to void a paid invoice", async () => {
        const deps = makeDeps(seed());
        await expect(voidPlatformInvoice({ ...input, expectedStatus: "paid" }, makeOperator(), deps)).rejects.toThrow(
            /expectedStatus/,
        );
    });
});

describe("cancelPlatformSubscription", () => {
    const input = { subscriptionId: SUB_ID, expectedStatus: "active", reason: REASON };

    function activeSeed(): Db {
        const db = seed();
        db.subscriptions![0]!.status = "active";
        return db;
    }

    it("a lost provider id refuses the cancel until the operator confirms it at the provider", async () => {
        const db = activeSeed();
        const deps = makeDeps(db);
        await expect(cancelPlatformSubscription(input, makeOperator(), deps)).rejects.toThrow(/provider subscription id is not stored.*Nothing was changed/);
        expect(db.subscriptions![0]!.status).toBe("active");
        expect(db.auditLogs).toEqual([]);

        const confirmed = await runBillingAdminAction("confirm-provider-cancelled", input, makeOperator(), deps);
        expect(confirmed).toMatchObject({ applied: true, status: "active" });
        expect(db.subscriptions![0]).toMatchObject({ status: "active", paypalCancelledAt: NOW });

        await cancelPlatformSubscription(input, makeOperator(), deps);
        expect(db.subscriptions![0]!.status).toBe("cancelled");
        expect(provider.cancelSubscription).not.toHaveBeenCalled();
        expect(db.auditLogs!.map((log) => log.action)).toEqual(["billing.subscription.provider_cancel_confirmed", "billing.subscription.cancel"]);
    });

    it("confirming clears the retry flag of an ended row; twice changes nothing", async () => {
        const db = seed();
        Object.assign(db.subscriptions![0]!, { status: "cancelled", meta: { pendingProviderCancel: { since: NOW, attempts: 3 } } });
        const deps = makeDeps(db);
        const confirm = () => runBillingAdminAction("confirm-provider-cancelled", { ...input, expectedStatus: "cancelled" }, makeOperator(), deps);
        expect((await confirm()).applied).toBe(true);
        expect(db.subscriptions![0]!.meta).toEqual({ providerCancel: { at: NOW, code: "operator_confirmed" } });
        expect((await confirm()).applied).toBe(false);
        expect(db.auditLogs).toHaveLength(1);
    });

    it("confirming with a stored id also cancels at the provider", async () => {
        const db = activeSeed();
        db.merchantAccounts = [{ _id: MA_ID, tenantId: SYSTEM, provider: "paypal" }];
        db.subscriptions![0]!.providerSubscription = { provider: "paypal", id: "I-1", merchantAccountId: MA_ID };
        await runBillingAdminAction("confirm-provider-cancelled", input, makeOperator(), makeDeps(db));
        expect(provider.cancelSubscription).toHaveBeenCalledWith("I-1", expect.any(String));
        expect(db.subscriptions![0]!.meta).toMatchObject({ providerCancel: { code: "cancelled" } });
    });

    it.each([
        ["a passing provider error changes nothing", "PayPal 503", false],
        ["an id the provider doesn't know takes the operator's word", "404 RESOURCE_NOT_FOUND", true],
    ])("confirming with a stored id: %s", async (_label, message, confirmed) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const db = activeSeed();
        db.merchantAccounts = [{ _id: MA_ID, tenantId: SYSTEM, provider: "paypal" }];
        db.subscriptions![0]!.providerSubscription = { provider: "paypal", id: "I-1", merchantAccountId: MA_ID, authorizedAt: NOW };
        provider.cancelSubscription.mockRejectedValueOnce(new Error(message));
        const run = runBillingAdminAction("confirm-provider-cancelled", input, makeOperator(), makeDeps(db));
        if (confirmed) {
            await run;
            expect(db.subscriptions![0]!.meta).toMatchObject({ providerCancel: { code: "operator_confirmed" } });
            return;
        }
        await expect(run).rejects.toThrow(/nothing was changed/);
        expect(db.subscriptions![0]!.paypalCancelledAt).toBeFalsy();
        expect(db.auditLogs).toEqual([]);
    });

    it("a live subscription whose payment account is gone can be confirmed, then cancelled", async () => {
        const db = activeSeed();
        db.subscriptions![0]!.providerSubscription = { provider: "paypal", id: "I-1", merchantAccountId: null };
        const deps = makeDeps(db);
        await expect(cancelPlatformSubscription(input, makeOperator(), deps)).rejects.toThrow(/Merchant account not found/);
        await runBillingAdminAction("confirm-provider-cancelled", input, makeOperator(), deps);
        await cancelPlatformSubscription(input, makeOperator(), deps);
        expect(db.subscriptions![0]).toMatchObject({ status: "cancelled", paypalCancelledAt: NOW });
    });

    it("a free subscription never had one: skips the provider and cancels", async () => {
        const db = activeSeed();
        db.subscriptions![0]!.price = 0;
        const deps = makeDeps(db);
        await cancelPlatformSubscription(input, makeOperator(), deps);
        expect(deps.initializePaymentProvider).not.toHaveBeenCalled();
        expect(db.subscriptions![0]).toEqual(expect.objectContaining({ status: "cancelled", cancelAt: NOW }));
        expect(db.subscriptions![0]!.paypalCancelledAt).toBeUndefined();
        expect(db.auditLogs).toEqual([
            expect.objectContaining({
                action: "billing.subscription.cancel",
                after: expect.objectContaining({ providerCancel: "skipped_no_provider_subscription" }),
            }),
        ]);
    });

    it("the workspace goes read-only: tenant paused and the bill-to emailed once, after the commit", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = withProviderSubscription(activeSeed());
        db.tenants![0]!.status = "active";
        db.subscriptions![0]!.billToDisplay = { name: "Owner", email: "owner@tenant.test" };
        const sendEmails = vi.fn().mockResolvedValue(undefined);
        const deps = { ...makeDeps(db), sendEmails };
        await cancelPlatformSubscription(input, makeOperator(), deps);
        await cancelPlatformSubscription(input, makeOperator(), deps); // double submit: not applied
        expect(db.tenants![0]!.status).toBe("paused");
        expect(sendEmails).toHaveBeenCalledTimes(1);
        expect(sendEmails).toHaveBeenCalledWith(expect.objectContaining({ recipients: ["owner@tenant.test"] }));
        const { operations } = deps.addItemsWithTransaction.mock.calls[0]![0];
        expect(operations[0]).toEqual(expect.objectContaining({
            rawUpdate: { $set: expect.objectContaining({ status: "cancelled", "meta.pendingTenantSync": expect.objectContaining({ reason: "cancelled" }) }) },
        }));
        vi.unstubAllEnvs();
    });

    it("a provider failure writes nothing and leaves the tenant active", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = withProviderSubscription(activeSeed());
        db.tenants![0]!.status = "active";
        provider.cancelSubscription.mockRejectedValue(new Error("network down"));
        await expect(cancelPlatformSubscription(input, makeOperator(), makeDeps(db))).rejects.toThrow(/Provider cancellation failed/);
        expect(db.tenants![0]!.status).toBe("active");
        vi.unstubAllEnvs();
    });

    it("cancels at the provider (SYSTEM merchant account) before writing our records", async () => {
        const db = withProviderSubscription(activeSeed());
        const deps = makeDeps(db);
        await cancelPlatformSubscription(input, makeOperator(), deps);

        expect(deps.initializePaymentProvider).toHaveBeenCalledWith(
            expect.objectContaining({ provider: "paypal", tenantId: SYSTEM, merchantAccount: expect.objectContaining({ _id: MA_ID }) }),
        );
        expect(provider.cancelSubscription).toHaveBeenCalledWith("I-PAYPAL-SUB", expect.any(String));
        expect(provider.cancelSubscription.mock.invocationCallOrder[0]).toBeLessThan(
            deps.addItemsWithTransaction.mock.invocationCallOrder[0]!,
        );
        expect(db.subscriptions![0]).toEqual(
            expect.objectContaining({ status: "cancelled", cancelAt: NOW, paypalCancelledAt: NOW }),
        );
        expect(db.auditLogs![0]!.after).toEqual(expect.objectContaining({ providerCancel: "cancelled" }));
    });

    it("provider failure: no DB write, no audit, clear error", async () => {
        const db = withProviderSubscription(activeSeed());
        const deps = makeDeps(db);
        provider.cancelSubscription.mockRejectedValue(new Error("The operation was aborted due to timeout"));
        await expect(cancelPlatformSubscription(input, makeOperator(), deps)).rejects.toThrow(
            /Provider cancellation failed.*nothing was changed/,
        );
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(db.subscriptions![0]!.status).toBe("active");
        expect(db.auditLogs).toEqual([]);
    });

    it.each([
        ["an 'already cancelled' error", () => provider.cancelSubscription.mockRejectedValue(new Error("Subscription already cancelled"))],
        ["a 'not found' error for one never authorized", () => provider.cancelSubscription.mockRejectedValue(new Error("404 RESOURCE_NOT_FOUND"))],
        [
            "an error while the provider reports it cancelled",
            () => {
                provider.cancelSubscription.mockRejectedValue(new Error("boom"));
                provider.getSubscriptionDetails.mockResolvedValue({ status: "CANCELLED" });
            },
        ],
    ])("treats %s as success", async (_label, arrange) => {
        arrange();
        const db = withProviderSubscription(activeSeed());
        await cancelPlatformSubscription(input, makeOperator(), makeDeps(db));
        expect(db.subscriptions![0]!.status).toBe("cancelled");
        expect(db.auditLogs![0]!.after).toEqual(expect.objectContaining({ providerCancel: "already_ended" }));
    });

    it("a stale expected status never calls the provider", async () => {
        const db = withProviderSubscription(seed());
        const deps = makeDeps(db);
        await cancelPlatformSubscription(input, makeOperator(), deps);
        expect(provider.cancelSubscription).not.toHaveBeenCalled();
    });

    it("is a no-op on a wrong expected status", async () => {
        const db = seed();
        const deps = makeDeps(db);
        const result = await cancelPlatformSubscription(input, makeOperator(), deps);
        expect(result.applied).toBe(false);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
    });
});

// ---------- 4. tenant re-activation ----------

describe("reactivateTenant", () => {
    const input = { tenantId: TENANT, expectedStatus: "paused", reason: REASON };

    it("moves a paused tenant with an active paid subscription to active with an audit record", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = seed();
        db.subscriptions![0] = makeSubscription({ status: "active" });
        const deps = makeDeps(db);
        const result = await reactivateTenant(input, makeOperator(), deps);
        expect(result).toEqual(expect.objectContaining({ applied: true, status: "active" }));
        const { operations } = deps.addItemsWithTransaction.mock.calls[0]![0];
        expect(operations[0]).toEqual(expect.objectContaining({ filter: { _id: TENANT, status: "paused" } }));
        expect(db.tenants![0]!.status).toBe("active");
        expect(db.auditLogs).toEqual([
            expect.objectContaining({ action: "billing.tenant.reactivate", targetModel: "Tenant", targetTenantId: TENANT }),
        ]);
        vi.unstubAllEnvs();
    });

    it.each([
        ["no active subscription", () => makeSubscription({ status: "suspended" })],
        ["an active subscription on the default (unpaid) plan", () => makeSubscription({ status: "active", planId: "64b0000000000000000000f0" })],
        ["only another tenant's active subscription", () => makeSubscription({ status: "active", parent_id: "64b0000000000000000000ab" })],
        ["a tenant-owned (non-platform) active subscription", () => makeSubscription({ status: "active", tenantId: TENANT })],
    ])("refuses with %s: nothing written, the tenant stays paused", async (_label, sub) => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = seed();
        db.subscriptions![0] = sub();
        const deps = makeDeps(db);
        await expect(reactivateTenant(input, makeOperator(), deps)).rejects.toThrow(/no active paid subscription/);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(db.tenants![0]!.status).toBe("paused");
        vi.unstubAllEnvs();
    });

    it("is a no-op when the tenant is already active", async () => {
        const db = seed();
        db.tenants![0]!.status = "active";
        const deps = makeDeps(db);
        expect((await reactivateTenant(input, makeOperator(), deps)).applied).toBe(false);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
    });
});

// ---------- 5. refund ----------

describe("refundPlatformInvoice", () => {
    const input = { invoiceId: INV_ID, expectedStatus: "paid", reason: REASON };

    function paidSeed(): Db {
        const db = seed();
        db.invoices![0]!.status = "paid";
        db.subscriptions![0]!.status = "active";
        return db;
    }

    it("marks the invoice refunded without touching the subscription", async () => {
        const db = paidSeed();
        const result = await refundPlatformInvoice(input, makeOperator(), makeDeps(db));
        expect(result).toEqual(expect.objectContaining({ applied: true, status: "refunded" }));
        expect(db.invoices![0]!.status).toBe("refunded");
        expect(db.subscriptions![0]!.status).toBe("active");
        expect(db.auditLogs).toHaveLength(1);
    });

    it("optionally ends the subscription in the same transaction, one audit per target", async () => {
        const db = withProviderSubscription(paidSeed());
        const deps = makeDeps(db);
        await refundPlatformInvoice(
            { ...input, endSubscription: true, expectedSubscriptionStatus: "active" },
            makeOperator(),
            deps,
        );
        expect(deps.addItemsWithTransaction).toHaveBeenCalledTimes(1);
        expect(db.subscriptions![0]).toEqual(expect.objectContaining({ status: "cancelled", cancelAt: NOW }));
        expect(db.auditLogs!.map((a) => a.targetModel)).toEqual(["Invoice", "Subscription"]);
        expect(
            await hasVerifiedPlatformPayment({
                subscription: makeSubscription(),
                systemTenantId: SYSTEM,
                getDataFromDb: deps.getDataFromDb,
                models: {},
            }),
        ).toBe(false);
    });

    it("endSubscription pauses the tenant (no other active plan)", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = withProviderSubscription(paidSeed());
        db.tenants![0]!.status = "active";
        await refundPlatformInvoice({ ...input, endSubscription: true, expectedSubscriptionStatus: "active" }, makeOperator(), makeDeps(db));
        expect(db.tenants![0]!.status).toBe("paused");
        vi.unstubAllEnvs();
    });

    it("a refund that does not end the subscription leaves the tenant active", async () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = paidSeed();
        db.tenants![0]!.status = "active";
        await refundPlatformInvoice(input, makeOperator(), makeDeps(db));
        expect(db.tenants![0]!.status).toBe("active");
        vi.unstubAllEnvs();
    });

    it("endSubscription cancels at the provider first; provider failure writes nothing", async () => {
        const db = withProviderSubscription(paidSeed());
        const deps = makeDeps(db);
        provider.cancelSubscription.mockRejectedValue(new Error("network down"));
        await expect(
            refundPlatformInvoice({ ...input, endSubscription: true, expectedSubscriptionStatus: "active" }, makeOperator(), deps),
        ).rejects.toThrow(/Provider cancellation failed/);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(db.invoices![0]!.status).toBe("paid");
        expect(db.auditLogs).toEqual([]);
    });

    it("endSubscription records the provider cancellation in the subscription audit", async () => {
        const db = withProviderSubscription(paidSeed());
        await refundPlatformInvoice(
            { ...input, endSubscription: true, expectedSubscriptionStatus: "active" },
            makeOperator(),
            makeDeps(db),
        );
        expect(provider.cancelSubscription).toHaveBeenCalledTimes(1);
        expect(db.auditLogs![1]!.after).toEqual(expect.objectContaining({ providerCancel: "cancelled" }));
    });

    it("refund alone never calls the provider", async () => {
        const db = withProviderSubscription(paidSeed());
        await refundPlatformInvoice(input, makeOperator(), makeDeps(db));
        expect(provider.cancelSubscription).not.toHaveBeenCalled();
    });

    it("writes nothing when the subscription is not in its expected status", async () => {
        const db = paidSeed();
        const deps = makeDeps(db);
        await expect(
            refundPlatformInvoice({ ...input, endSubscription: true, expectedSubscriptionStatus: "paused" }, makeOperator(), deps),
        ).rejects.toThrow(/subscription status changed/);
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(db.invoices![0]!.status).toBe("paid");
    });

    it("is a no-op on a second submit", async () => {
        const db = paidSeed();
        const deps = makeDeps(db);
        await refundPlatformInvoice(input, makeOperator(), deps);
        expect((await refundPlatformInvoice(input, makeOperator(), deps)).applied).toBe(false);
        expect(db.auditLogs).toHaveLength(1);
    });

    it("only refunds from paid", async () => {
        const deps = makeDeps(seed());
        await expect(refundPlatformInvoice({ ...input, expectedStatus: "pending" }, makeOperator(), deps)).rejects.toThrow(
            /expectedStatus/,
        );
    });
});

// ---------- billing-off industries (industry-features C03) ----------

describe("billing-off industry", () => {
    const BILLING_OFF = "poc_a";
    const isBillingEnabledForIndustry = (industry: unknown) => industry !== BILLING_OFF;
    const PLATFORM_ACTIONS: Array<[string, Row]> = [
        ["comp-subscription", { subscriptionId: SUB_ID, expectedStatus: "active", periodEnd: FUTURE }],
        ["cancel-subscription", { subscriptionId: SUB_ID, expectedStatus: "active" }],
        ["reactivate-tenant", { tenantId: TENANT, expectedStatus: "paused" }],
    ];

    function industrySeed(industry: string): Db {
        const db = withProviderSubscription(seed());
        db.subscriptions![0] = makeSubscription({ status: "active" });
        db.tenants![0] = { ...makeTenant(), industry };
        return db;
    }

    it.each(PLATFORM_ACTIONS)("%s is refused before any write", async (action, input) => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = industrySeed(BILLING_OFF);
        const deps = { ...makeDeps(db), isBillingEnabledForIndustry };
        await expect(runBillingAdminAction(action, { ...input, reason: REASON }, makeOperator(), deps)).rejects.toThrow(
            "Billing is not enabled for this workspace's industry.",
        );
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
        expect(provider.cancelSubscription).not.toHaveBeenCalled();
        expect(db.auditLogs).toEqual([]);
        expect(db.tenants![0]!.status).toBe("paused");
        vi.unstubAllEnvs();
    });

    it.each(PLATFORM_ACTIONS)("%s on a billing-on industry applies as before", async (action, input) => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "64b0000000000000000000f0");
        const db = industrySeed("weddings");
        const deps = { ...makeDeps(db), isBillingEnabledForIndustry };
        const result = await runBillingAdminAction(action, { ...input, reason: REASON }, makeOperator(), deps);
        expect(result.applied).toBe(true);
        expect(deps.addItemsWithTransaction).toHaveBeenCalledTimes(1);
        vi.unstubAllEnvs();
    });

    it("refund-invoice with endSubscription is refused before the provider call or any write", async () => {
        const db = industrySeed(BILLING_OFF);
        db.invoices![0]!.status = "paid";
        const deps = { ...makeDeps(db), isBillingEnabledForIndustry };
        const input = { invoiceId: INV_ID, expectedStatus: "paid", endSubscription: true, expectedSubscriptionStatus: "active", reason: REASON };
        await expect(runBillingAdminAction("refund-invoice", input, makeOperator(), deps)).rejects.toThrow(
            "Billing is not enabled for this workspace's industry.",
        );
        expect(provider.cancelSubscription).not.toHaveBeenCalled();
        expect(deps.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
        expect(db.invoices![0]!.status).toBe("paid");
        expect(db.subscriptions![0]!.status).toBe("active");
        expect(db.auditLogs).toEqual([]);
    });

    it("refund-invoice without endSubscription still applies on a billing-off tenant", async () => {
        const db = industrySeed(BILLING_OFF);
        db.invoices![0]!.status = "paid";
        const deps = { ...makeDeps(db), isBillingEnabledForIndustry };
        const input = { invoiceId: INV_ID, expectedStatus: "paid", reason: REASON };
        expect((await runBillingAdminAction("refund-invoice", input, makeOperator(), deps)).applied).toBe(true);
        expect(db.invoices![0]!.status).toBe("refunded");
        expect(db.subscriptions![0]!.status).toBe("active");
    });

    it("the tenant overview of a billing-off tenant with no subscription lists none", async () => {
        const db: Db = { subscriptions: [], invoices: [], tenants: [{ ...makeTenant({ status: "active" }), industry: BILLING_OFF }], checkoutSessions: [] };
        const overview = await getTenantBillingOverview(new URLSearchParams({ tenantId: TENANT }), makeOperator(), makeDeps(db));
        expect(overview.subscriptions).toEqual([]);
        expect(overview.tenant).toEqual(expect.objectContaining({ status: "active" }));
    });
});
