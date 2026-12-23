/**
 * activatePaidSubscriptions must only activate a platform subscription from a
 * SYSTEM-issued invoice backed by a verified provider payment. Regression for
 * the forged self-issued "paid" invoice (tenant invoice pointing at its own
 * pending platform subscription, status edited to paid).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { activatePaidSubscriptions } from "../helpers/subscriptionLifecycle";
import { hasVerifiedPlatformPayment } from "../helpers/platformPaymentVerification";
import {
    isRecord,
    type DbFilter,
    type InvoiceDoc,
    type SubscriptionDoc,
    type TransactionDoc,
    type UpdateItemFromDb,
} from "../documents";
import { mockGetDataFromDb } from "./fakeDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));
vi.mock("@moix197/server-helpers", () => ({
    resolveRecipients: vi.fn().mockResolvedValue([]),
    getUserDisplay: vi.fn().mockResolvedValue({ name: "T", email: "t@t.com" }),
}));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const SUB_ID = "0000000000000000000000b1";
const INV_ID = "0000000000000000000000c1";
const TX_ID = "0000000000000000000000d1";

type Row = Record<string, unknown>;

function makeSubscription(overrides: Partial<SubscriptionDoc> = {}): SubscriptionDoc & Row {
    return {
        _id: SUB_ID,
        tenantId: SYSTEM,
        parentModel: "Tenant",
        parent_id: TENANT,
        billingAccountCustomerId: TENANT,
        planId: "0000000000000000000000e1",
        price: 20,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        status: "pending_activation",
        ...overrides,
    };
}

function makePlatformInvoice(overrides: Partial<InvoiceDoc> = {}): Partial<InvoiceDoc> & Row {
    return {
        _id: INV_ID,
        tenantId: SYSTEM,
        kind: "recurring",
        parentModel: "Subscription",
        parent_id: SUB_ID,
        subscriptionId: SUB_ID,
        payerCustomerId: TENANT,
        amountDue: 20,
        currency: "USD",
        provider: "paypal",
        status: "paid",
        transactions: [TX_ID],
        ...overrides,
    };
}

function makeTransaction(overrides: Partial<TransactionDoc> = {}): Partial<TransactionDoc> & Row {
    return {
        _id: TX_ID,
        tenantId: SYSTEM,
        invoiceId: INV_ID,
        transactionId: "PAYPAL-SALE-1",
        provider: "paypal",
        amount: 20,
        currency: "USD",
        status: "paid",
        ...overrides,
    };
}

/** Minimal Mongo-ish matcher: equality, $in, $ne, $or (ids compared as strings). */
function matches(row: Row, filter: DbFilter): boolean {
    return Object.entries(filter).every(([key, cond]) => {
        if (key === "$or") return Array.isArray(cond) && cond.some((f) => isRecord(f) && matches(row, f));
        const value = row[key];
        if (isRecord(cond) && Array.isArray(cond.$in)) {
            return cond.$in.some((c) => String(c) === String(value));
        }
        if (isRecord(cond) && "$ne" in cond) {
            return String(value) !== String(cond.$ne);
        }
        return value !== undefined && String(value) === String(cond);
    });
}

function makeDeps(db: Record<string, Row[]>) {
    const getDataFromDb = mockGetDataFromDb(async ({ category, data }) =>
        (db[category] ?? []).filter((row) => matches(row, data)),
    );
    return {
        getDataFromDb,
        updateItemFromDb: vi.fn<UpdateItemFromDb>().mockResolvedValue({}),
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        initializePaymentProvider: vi.fn(),
        sendEmails: vi.fn(),
        models: {},
        systemTenantId: SYSTEM,
    };
}

function subscriptionWrites(deps: ReturnType<typeof makeDeps>) {
    return deps.updateItemFromDb.mock.calls.filter(
        ([arg]) => arg.category === "subscriptions",
    );
}

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("activatePaidSubscriptions — issuer and payment verification", () => {
    it("does NOT activate from a self-issued paid invoice in the tenant's own tenant", async () => {
        // Tenant-issued invoice (checkout with parentModel=Subscription), status
        // edited to paid, even backed by a real capture to the tenant's account.
        const forged = makePlatformInvoice({
            tenantId: TENANT,
            kind: "one_time",
            subscriptionId: null,
            payerCustomerId: "0000000000000000000000f1",
        });
        const deps = makeDeps({
            subscriptions: [makeSubscription()],
            invoices: [forged],
            transactions: [makeTransaction({ tenantId: TENANT })],
        });

        const result = await activatePaidSubscriptions(deps);

        expect(result.processed).toBe(0);
        expect(subscriptionWrites(deps)).toHaveLength(0);
        expect(deps.secureBroadcast).not.toHaveBeenCalled();
    });

    it("does NOT activate from a platform invoice marked paid without a transaction", async () => {
        const deps = makeDeps({
            subscriptions: [makeSubscription()],
            invoices: [makePlatformInvoice({ transactions: [] })],
            transactions: [],
        });

        await activatePaidSubscriptions(deps);

        expect(subscriptionWrites(deps)).toHaveLength(0);
    });

    it("does NOT activate when the linked payment does not cover the charge", async () => {
        const deps = makeDeps({
            subscriptions: [makeSubscription()],
            invoices: [makePlatformInvoice()],
            transactions: [makeTransaction({ amount: 1 })],
        });

        await activatePaidSubscriptions(deps);

        expect(subscriptionWrites(deps)).toHaveLength(0);
    });

    it("activates from a platform invoice with a verified provider payment", async () => {
        const deps = makeDeps({
            subscriptions: [makeSubscription()],
            invoices: [makePlatformInvoice()],
            transactions: [makeTransaction()],
        });

        const result = await activatePaidSubscriptions(deps);

        expect(result.processed).toBe(1);
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: SUB_ID,
                data: expect.objectContaining({ status: "active" }),
                filterValues: { tenantId: SYSTEM, status: "pending_activation" },
            }),
        );
    });
});

describe("hasVerifiedPlatformPayment", () => {
    const base = () => ({
        subscriptions: [makeSubscription()],
        invoices: [makePlatformInvoice()],
        transactions: [makeTransaction()],
    });

    async function verify(db: Record<string, Row[]>, sub = makeSubscription()) {
        const deps = makeDeps(db);
        return hasVerifiedPlatformPayment({
            subscription: sub,
            systemTenantId: SYSTEM,
            getDataFromDb: deps.getDataFromDb,
            models: {},
        });
    }

    it("accepts the legitimate webhook-recorded payment", async () => {
        expect(await verify(base())).toBe(true);
    });

    it("rejects a transaction not linked on the invoice", async () => {
        expect(await verify({ ...base(), invoices: [makePlatformInvoice({ transactions: [] })] })).toBe(false);
    });

    it("rejects a transaction without a provider transaction id", async () => {
        expect(await verify({ ...base(), transactions: [makeTransaction({ transactionId: "" })] })).toBe(false);
    });

    it("rejects a currency mismatch", async () => {
        expect(await verify({ ...base(), transactions: [makeTransaction({ currency: "ARS" })] })).toBe(false);
    });

    it("rejects a platform invoice billed to another tenant", async () => {
        const other = makePlatformInvoice({ payerCustomerId: "0000000000000000000000ab" });
        expect(await verify({ ...base(), invoices: [other] })).toBe(false);
    });

    it("accepts a prorated upgrade charge recorded in meta.proratedAmount", async () => {
        const sub = makeSubscription({ meta: { proratedAmount: 7.5 } });
        const db = {
            ...base(),
            invoices: [makePlatformInvoice({ amountDue: 7.5 })],
            transactions: [makeTransaction({ amount: 7.5 })],
        };
        expect(await verify(db, sub)).toBe(true);
    });
});

describe("activatePaidSubscriptions — billing period switch", () => {
    const ACTIVE_ID = "0000000000000000000000b0";

    async function run(interval: string) {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const base = makeDeps({
            subscriptions: [
                makeSubscription({ interval } as Partial<SubscriptionDoc>),
                makeSubscription({ _id: ACTIVE_ID, status: "active", interval: "month" } as Partial<SubscriptionDoc>),
            ],
            invoices: [makePlatformInvoice()],
            transactions: [makeTransaction()],
        });
        const deps = { ...base, addItemToDb: vi.fn().mockResolvedValue({}) };
        await activatePaidSubscriptions(deps);
        const statusOf = (id: string) =>
            subscriptionWrites(deps)
                .filter(([arg]) => arg.id === id)
                .map(([arg]) => ({ ...arg.data, ...(isRecord(arg.customUpdateField) ? arg.customUpdateField.$set as object : {}) }))
                .map((data) => Reflect.get(data, "status"))
                .filter(Boolean);
        return { deps, statusOf };
    }

    it("ends a paid yearly checkout, keeps the monthly plan and leaves an audit record", async () => {
        const { deps, statusOf } = await run("year");

        expect(statusOf(SUB_ID)).toEqual(["cancelled"]);
        expect(statusOf(ACTIVE_ID)).toEqual([]);
        expect(deps.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "auditLogs",
                data: expect.objectContaining({ action: "billing.subscription.period_switch_refused" }),
            }),
        );
    });

    it("still activates a paid checkout with the same period", async () => {
        const { statusOf } = await run("month");

        expect(statusOf(SUB_ID)).toEqual(["active"]);
        expect(statusOf(ACTIVE_ID)).toEqual(["cancelled"]);
    });
});
