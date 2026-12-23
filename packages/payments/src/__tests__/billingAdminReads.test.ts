/**
 * Operator billing reads (tenant search + one tenant's platform billing
 * overview). DI mock of getDataFromDb keyed by category; asserts the scoping
 * filters, input validation, caps and the field whitelist.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    buildTenantSearchFilter,
    getTenantBillingOverview,
    searchTenantsForOperator,
    type BillingReadDeps,
} from "../helpers/billingAdminReads";
import type { BillingOperator } from "../helpers/billingAdminCore";

const SYSTEM = "64b000000000000000000009";
const TENANT = "64b0000000000000000000aa";
const SUB_ID = "64b0000000000000000000b1";
const INV_ID = "64b0000000000000000000c1";
const SUB_2 = "64b0000000000000000000b2";
const INV_2 = "64b0000000000000000000c2";
const CREATED = new Date("2026-11-01T00:00:00Z");

type Row = Record<string, unknown>;
type Call = { category: string; data: Row; select?: string; sort?: Row; limit?: number; skip?: number };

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

function makeTenant(overrides: Row = {}): Row {
    return {
        _id: TENANT,
        tenantId: TENANT,
        name: "Studio Azul",
        slug: "studio-azul",
        status: "paused",
        industry: "weddings",
        createdAt: CREATED,
        branding: { logoUrl: "x" },
        ...overrides,
    };
}

function makeSubscription(overrides: Row = {}): Row {
    return {
        _id: SUB_ID,
        tenantId: SYSTEM,
        parentModel: "Tenant",
        parent_id: TENANT,
        planName: "Pro",
        status: "active",
        price: 20,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
        cancelAt: null,
        meta: { compedBy: { at: CREATED, until: new Date("2027-01-01T00:00:00Z"), auditLogId: "x" }, secret: "s" },
        billToDisplay: { email: "owner@x.com" },
        createdAt: CREATED,
        ...overrides,
    };
}

function makeInvoice(overrides: Row = {}): Row {
    return {
        _id: INV_ID,
        tenantId: SYSTEM,
        seqId: 7,
        kind: "recurring",
        status: "refunded",
        amountDue: 20,
        currency: "USD",
        parentModel: "Subscription",
        parent_id: SUB_ID,
        subscriptionId: null,
        payerCustomerId: TENANT,
        billToEmail: "owner@x.com",
        meta: { raw: { card: "4111" } },
        createdAt: CREATED,
        ...overrides,
    };
}

let store: Record<string, Row[]>;
let getDataFromDb: ReturnType<typeof vi.fn<(args: Call) => Promise<Row[]>>>;
const calls = (category: string): Call[] =>
    getDataFromDb.mock.calls.map((c) => c[0]).filter((c) => c.category === category);

function makeDeps(): BillingReadDeps {
    return { getDataFromDb, models: {}, systemTenantId: SYSTEM };
}

beforeEach(() => {
    store = {
        tenants: [makeTenant()],
        subscriptions: [makeSubscription()],
        checkoutSessions: [
            { targetId: SUB_ID, provider: "paypal", providerSessionId: "I-123", rawResponse: { token: "t" }, createdAt: CREATED },
        ],
        invoices: [makeInvoice()],
        transactions: [{ invoiceId: INV_ID, status: "paid", createdAt: new Date("2026-11-02T00:00:00Z") }],
        auditLogs: [{ targetId: INV_ID, createdAt: new Date("2026-11-03T00:00:00Z") }],
    };
    getDataFromDb = vi.fn(async ({ category, data, limit }: Call) =>
        (store[category] ?? []).filter((row) => matchesKeys(row, data)).slice(0, limit),
    );
});

/** Fake filter on the per-key fields (`targetId` / `invoiceId` / `status`): exact value or `$in`. */
function matchesKeys(row: Row, data: Row): boolean {
    return ["targetId", "invoiceId", "status"].every((key) => {
        const condition = data[key];
        if (condition === undefined || !(key in row)) return true;
        const allowed = (condition as { $in?: unknown[] }).$in;
        return Array.isArray(allowed) ? allowed.includes(row[key]) : row[key] === condition;
    });
}

describe("searchTenantsForOperator", () => {
    const search = (q: string, operator = makeOperator()) =>
        searchTenantsForOperator(new URLSearchParams({ q }), operator, makeDeps());

    it("returns whitelisted tenant summaries, capped and sorted by name", async () => {
        const result = await search("azul");
        expect(result).toEqual([
            {
                _id: TENANT,
                name: "Studio Azul",
                slug: "studio-azul",
                status: "paused",
                industry: "weddings",
                createdAt: CREATED.toISOString(),
            },
        ]);
        expect(calls("tenants")[0]).toEqual(expect.objectContaining({ sort: { name: 1 }, limit: 20 }));
    });

    it.each(["", "a", "x".repeat(101)])("rejects query %j before reading", async (q) => {
        await expect(search(q)).rejects.toThrow(/q must be/);
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects a non-operator before reading", async () => {
        await expect(search("azul", makeOperator({ membershipTenantId: TENANT }))).rejects.toThrow(/system owner/);
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("drops rows beyond the cap", async () => {
        store.tenants = Array.from({ length: 25 }, (_, i) => makeTenant({ name: `T${i}` }));
        expect(await search("t1")).toHaveLength(20);
    });
});

describe("buildTenantSearchFilter", () => {
    it("escapes regex metacharacters (no injection / ReDoS)", () => {
        const { $or } = buildTenantSearchFilter("a.*(b") as { $or: Row[] };
        const name = $or[0]!.name as RegExp;
        expect(name.test("xa.*(by")).toBe(true);
        expect(name.test("aXXb")).toBe(false);
        expect(($or[1]!.slug as RegExp).source).toBe("^a\\.\\*\\(b");
        expect($or).toHaveLength(2);
    });

    it("adds an exact id clause for a full id", () => {
        const { $or } = buildTenantSearchFilter(TENANT.toUpperCase()) as { $or: Row[] };
        expect($or).toContainEqual({ _id: TENANT });
    });

    it("adds an id range for a hex prefix of 4+ chars only", () => {
        const { $or } = buildTenantSearchFilter("64b0") as { $or: Row[] };
        expect($or).toContainEqual({
            _id: { $gte: "64b000000000000000000000", $lte: "64b0ffffffffffffffffffff" },
        });
        expect((buildTenantSearchFilter("64b") as { $or: Row[] }).$or).toHaveLength(2);
    });
});

describe("getTenantBillingOverview", () => {
    const overview = (params: Record<string, string>, operator = makeOperator()) =>
        getTenantBillingOverview(new URLSearchParams(params), operator, makeDeps());

    it("scopes every query to SYSTEM + the target tenant", async () => {
        await overview({ tenantId: TENANT });
        expect(calls("tenants")[0]!.data).toEqual({ _id: TENANT });
        expect(calls("subscriptions")[0]!.data).toEqual({ tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT });
        expect(calls("invoices")[0]).toEqual(
            expect.objectContaining({
                data: { tenantId: SYSTEM, payerCustomerId: TENANT },
                sort: { createdAt: -1 },
                limit: 21,
                skip: 0,
            }),
        );
        expect(calls("checkoutSessions")[0]).toEqual(
            expect.objectContaining({
                data: { tenantId: SYSTEM, targetModel: "Subscription", targetId: SUB_ID, status: "approved" },
                sort: { createdAt: -1 },
                limit: 1,
            }),
        );
        expect(calls("transactions")[0]).toEqual(
            expect.objectContaining({
                data: { tenantId: SYSTEM, invoiceId: INV_ID, status: { $in: ["paid", "refunded"] } },
                sort: { createdAt: 1 },
                limit: 10,
            }),
        );
        expect(calls("auditLogs")[0]!.data).toEqual({
            tenantId: SYSTEM,
            action: "billing.invoice.refund",
            targetId: { $in: [INV_ID] },
        });
    });

    it("returns whitelisted subscription and invoice fields only", async () => {
        const result = await overview({ tenantId: TENANT });
        expect(result.tenant).toEqual(expect.objectContaining({ _id: TENANT, status: "paused" }));
        expect(result.tenant).not.toHaveProperty("branding");
        expect(result.subscriptions[0]).toEqual({
            _id: SUB_ID,
            planName: "Pro",
            status: "active",
            price: 20,
            currency: "USD",
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: null,
            currentPeriodEnd: "2027-01-01T00:00:00.000Z",
            cancelAt: null,
            comp: { at: CREATED.toISOString(), until: "2027-01-01T00:00:00.000Z" },
            trialEndsAt: null,
            provider: "paypal",
            providerSubscriptionId: "I-123",
            createdAt: CREATED.toISOString(),
        });
        expect(result.invoices).toEqual({
            value: [
                {
                    _id: INV_ID,
                    seqId: 7,
                    status: "refunded",
                    kind: "recurring",
                    amountDue: 20,
                    currency: "USD",
                    periodStart: null,
                    periodEnd: null,
                    subscriptionId: SUB_ID,
                    provider: null,
                    createdAt: CREATED.toISOString(),
                    paidAt: "2026-11-02T00:00:00.000Z",
                    refundedAt: "2026-11-03T00:00:00.000Z",
                },
            ],
            hasMore: false,
            limit: 20,
            offset: 0,
        });
        expect(JSON.stringify(result)).not.toMatch(/4111|owner@x\.com|token|secret/);
    });

    // Regression: one shared `limit: ids * 5` (newest first) let a subscription
    // with many sessions push the others' sessions out of the result.
    it("looks up each subscription's provider session on its own", async () => {
        store.subscriptions = [makeSubscription(), makeSubscription({ _id: SUB_2 })];
        store.checkoutSessions = [
            ...Array.from({ length: 12 }, (_, i) => ({
                targetId: SUB_ID,
                provider: "paypal",
                providerSessionId: `I-${i}`,
                createdAt: CREATED,
            })),
            { targetId: SUB_2, provider: "mercadopago", providerSessionId: "MP-2", createdAt: CREATED },
        ];
        const result = await overview({ tenantId: TENANT });
        expect(result.subscriptions.map((s) => s.providerSubscriptionId)).toEqual(["I-0", "MP-2"]);
        expect(calls("checkoutSessions")).toHaveLength(2);
    });

    it("looks up each invoice's transactions on its own", async () => {
        store.invoices = [makeInvoice({ status: "paid" }), makeInvoice({ _id: INV_2, status: "paid" })];
        store.transactions = [
            ...Array.from({ length: 12 }, () => ({ invoiceId: INV_ID, status: "paid", createdAt: CREATED })),
            { invoiceId: INV_2, status: "paid", createdAt: new Date("2026-11-05T00:00:00Z") },
        ];
        const result = await overview({ tenantId: TENANT });
        expect(result.invoices.value.map((i) => i.paidAt)).toEqual([
            CREATED.toISOString(),
            "2026-11-05T00:00:00.000Z",
        ]);
    });

    // Regression: a provider refund webhook writes no audit record, so the
    // refund date showed as null.
    it("dates a webhook refund from the refunded transaction", async () => {
        store.auditLogs = [];
        store.transactions = [
            {
                invoiceId: INV_ID,
                status: "refunded",
                createdAt: new Date("2026-11-02T00:00:00Z"),
                updatedAt: new Date("2026-11-04T00:00:00Z"),
            },
        ];
        const [invoice] = (await overview({ tenantId: TENANT })).invoices.value;
        expect(invoice!.paidAt).toBe("2026-11-02T00:00:00.000Z");
        expect(invoice!.refundedAt).toBe("2026-11-04T00:00:00.000Z");
    });

    it("falls back to the refunded invoice's updatedAt", async () => {
        store.auditLogs = [];
        store.transactions = [];
        store.invoices = [makeInvoice({ updatedAt: new Date("2026-11-06T00:00:00Z") })];
        const [invoice] = (await overview({ tenantId: TENANT })).invoices.value;
        expect(invoice!.refundedAt).toBe("2026-11-06T00:00:00.000Z");
    });

    it("prefers the operator refund's audit record", async () => {
        store.transactions = [
            { invoiceId: INV_ID, status: "refunded", createdAt: CREATED, updatedAt: new Date("2026-11-09T00:00:00Z") },
        ];
        store.invoices = [makeInvoice({ updatedAt: new Date("2026-11-10T00:00:00Z") })];
        const [invoice] = (await overview({ tenantId: TENANT })).invoices.value;
        expect(invoice!.refundedAt).toBe("2026-11-03T00:00:00.000Z");
    });

    it("pages invoices with hasMore from one extra row", async () => {
        store.invoices = [makeInvoice({ _id: "64b0000000000000000000c1" }), makeInvoice({ _id: "64b0000000000000000000c2" })];
        const result = await overview({ tenantId: TENANT, _limit: "1", _offset: "3" });
        expect(calls("invoices")[0]).toEqual(expect.objectContaining({ limit: 2, skip: 3 }));
        expect(result.invoices).toEqual(expect.objectContaining({ hasMore: true, limit: 1, offset: 3 }));
        expect(result.invoices.value).toHaveLength(1);
    });

    it("skips the session/timestamp lookups when there are no rows", async () => {
        store.subscriptions = [];
        store.invoices = [];
        const result = await overview({ tenantId: TENANT });
        expect(result.subscriptions).toEqual([]);
        expect(calls("checkoutSessions")).toHaveLength(0);
        expect(calls("transactions")).toHaveLength(0);
    });

    it.each([
        [{ tenantId: '{"$ne":null}' }, /tenantId/],
        [{}, /tenantId/],
        [{ tenantId: TENANT, _limit: "51" }, /_limit/],
        [{ tenantId: TENANT, _limit: "0" }, /_limit/],
        [{ tenantId: TENANT, _offset: "-1" }, /_offset/],
        [{ tenantId: TENANT, _offset: "5001" }, /_offset/],
    ])("rejects invalid input %j before reading", async (params, error) => {
        await expect(overview(params)).rejects.toThrow(error);
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects a non-operator before reading", async () => {
        await expect(overview({ tenantId: TENANT }, makeOperator({ systemRole: "user" }))).rejects.toThrow(/system owner/);
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("throws when the tenant does not exist, without reading billing rows", async () => {
        store.tenants = [];
        await expect(overview({ tenantId: TENANT })).rejects.toThrow("Tenant not found.");
        expect(calls("subscriptions")).toHaveLength(0);
        expect(calls("invoices")).toHaveLength(0);
    });
});
