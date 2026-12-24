/**
 * Webhook authority binding, end to end below the route: pick the verifying
 * account (URL only) → verify the MercadoPago signature with its secret →
 * parse (MP API mocked per access token) → dispatch with the account's
 * authority. Regression for: a tenant signing events with its OWN MercadoPago
 * account and pointing `external_reference` at a platform subscription.
 */
import crypto from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MercadoPagoProvider } from "../providers/mercadopago";
import { dispatchWebhookEvent, type WebhookDispatchResult } from "../helpers/webhookDispatcher";
import {
    buildWebhookAuthority,
    resolveWebhookMerchantAccount,
    scopeWebhookEventId,
    systemOnlyWebhookAuthority,
    type WebhookMerchantAccount,
} from "../helpers/webhookAuthority";
import type { MercadoPagoCredentials } from "../types";
import type { MerchantAccountCredentials, UpdateItemFromDb } from "../documents";
import { mockAddItemToDb, mockGetDataFromDb } from "./fakeDb";

// ==================== MP SDK mock: payments per access token ====================

type MpPayment = {
    id: number;
    status: string;
    external_reference: string;
    transaction_amount: number;
    currency_id: string;
    date_last_updated: string;
};
const mpPaymentsByToken = vi.hoisted(() => new Map<string, Map<string, unknown>>());
const paymentGetCalls = vi.hoisted(() => [] as Array<{ token: string; id: string }>);

vi.mock("mercadopago", () => {
    function MockMercadoPagoConfig(this: { accessToken: string }, config: { accessToken: string }) {
        this.accessToken = config.accessToken;
    }
    function MockPayment(this: { get: unknown }, config: { accessToken: string }) {
        this.get = async ({ id }: { id: string }) => {
            paymentGetCalls.push({ token: config.accessToken, id });
            const payment = mpPaymentsByToken.get(config.accessToken)?.get(id);
            if (!payment) throw new Error("not found");
            return payment;
        };
    }
    // The charge that made that payment, under the same id.
    function MockInvoice(this: { get: unknown }, config: { accessToken: string }) {
        this.get = async ({ id }: { id: string }) => {
            paymentGetCalls.push({ token: config.accessToken, id });
            const payment = mpPaymentsByToken.get(config.accessToken)?.get(id) as MpPayment | undefined;
            if (!payment) throw new Error("not found");
            const { date_last_updated: last_modified, status, ...rest } = payment;
            return { ...rest, last_modified, status: "processed", payment: { id: payment.id, status } };
        };
    }
    function Unused() {}
    return {
        Invoice: MockInvoice,
        MercadoPagoConfig: MockMercadoPagoConfig,
        Payment: MockPayment,
        PreApproval: Unused,
        Preference: Unused,
        User: Unused,
    };
});

// ==================== Fixtures ====================

const SYSTEM_TENANT_ID = "64b000000000000000000001";
const TENANT_A = "64b0000000000000000000a1";
const SYSTEM_ACCOUNT_ID = "64b0000000000000000000f1";
const TENANT_A_ACCOUNT_ID = "64b0000000000000000000f2";
const PLATFORM_SUB_ID = "64b0000000000000000000b1";
const TENANT_A_INVOICE_ID = "64b0000000000000000000c1";
const UPDATED_AT = "2026-06-01T10:00:00.000-04:00";

function makeAccount(overrides: Partial<WebhookMerchantAccount> & { credentials: MercadoPagoCredentials }): WebhookMerchantAccount {
    return { _id: SYSTEM_ACCOUNT_ID, tenantId: SYSTEM_TENANT_ID, provider: "mercadopago", status: "connected", mode: "sandbox", ...overrides };
}
const systemAccount = makeAccount({ credentials: { mp_access_token: "sys-token", mp_webhook_secret: "sys-secret" } });
const tenantAccount = makeAccount({
    _id: TENANT_A_ACCOUNT_ID,
    tenantId: TENANT_A,
    credentials: { mp_access_token: "a-token", mp_webhook_secret: "a-secret" },
});

function makePayment(overrides: Partial<MpPayment> = {}): MpPayment {
    return {
        id: 5550001,
        status: "approved",
        external_reference: `${SYSTEM_TENANT_ID}:${PLATFORM_SUB_ID}`,
        transaction_amount: 100,
        currency_id: "ARS",
        date_last_updated: UPDATED_AT,
        ...overrides,
    };
}
function givenMpPayment(token: string, payment: MpPayment): void {
    if (!mpPaymentsByToken.has(token)) mpPaymentsByToken.set(token, new Map());
    mpPaymentsByToken.get(token)!.set(String(payment.id), payment);
}

// ==================== In-memory DB (DI mocks) ====================

type Row = Record<string, unknown>;
function matches(row: Row, filter: Record<string, unknown>): boolean {
    return Object.entries(filter).every(([key, value]) =>
        value !== null && typeof value === "object" ? true : String(row[key]) === String(value),
    );
}

function makeDb(seed: Record<string, Row[]>) {
    const tables: Record<string, Row[]> = { webhookEvents: [], ...seed };
    const getDataFromDb = mockGetDataFromDb(async (args) => {
        const rows = (tables[args.category] ?? []).filter((r) => matches(r, args.data));
        return args.limit ? rows.slice(0, args.limit) : rows;
    });
    const addItemToDb = mockAddItemToDb(async (args) => {
        const table = (tables[args.category] ??= []);
        if (args.category === "webhookEvents") {
            const dup = table.some(
                (r) => r.tenantId === args.data.tenantId && r.provider === args.data.provider && r.providerEventId === args.data.providerEventId,
            );
            if (dup) throw Object.assign(new Error("duplicate key"), { code: 11000 });
        }
        const row = { _id: `${args.category}-${table.length + 1}`, ...args.data };
        table.push(row);
        return row;
    });
    const updateItemFromDb = vi.fn<UpdateItemFromDb>(async (args) => {
        const row = (tables[args.category] ?? []).find((r) => String(r._id) === args.id);
        if (row) Object.assign(row, args.data);
        return { matchedCount: row ? 1 : 0 };
    });
    return { tables, getDataFromDb, addItemToDb, updateItemFromDb };
}
type Db = ReturnType<typeof makeDb>;

function businessWrites(db: Db): unknown[] {
    return [...db.addItemToDb.mock.calls, ...db.updateItemFromDb.mock.calls].filter(
        ([args]) => args.category !== "webhookEvents",
    );
}

// ==================== Pipeline (mirrors the [provider] route) ====================

function signedHeaders(dataId: string, secret: string): Record<string, string> {
    const ts = String(Math.floor(Date.now() / 1000));
    const requestId = "req-1";
    const v1 = crypto.createHmac("sha256", secret).update(`id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`).digest("hex");
    return { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId };
}

type PipelineOutcome =
    | { stage: "account" | "signature" }
    | { stage: "dispatched"; result: WebhookDispatchResult };

async function runMpWebhook(opts: {
    db: Db;
    accountParam: string | null;
    body: { type: string; data: { id: string }; resource?: unknown };
    signWith: string;
}): Promise<PipelineOutcome> {
    const { db } = opts;
    const readDeps = { getDataFromDb: db.getDataFromDb, models: {} };
    const resolution = await resolveWebhookMerchantAccount(
        { provider: "mercadopago", accountParam: opts.accountParam, systemTenantId: SYSTEM_TENANT_ID },
        readDeps,
    );
    if (!resolution.account) return { stage: "account" };
    const account = resolution.account;
    const provider = new MercadoPagoProvider(account.credentials, String(account.tenantId));
    const headers = signedHeaders(opts.body.data.id, opts.signWith);
    if (!(await provider.verifyWebhookSignature(headers, opts.body))) return { stage: "signature" };
    const event = await provider.parseWebhookEvent(headers, opts.body, {
        systemTenantId: SYSTEM_TENANT_ID,
        models: {},
        getDataFromDb: db.getDataFromDb,
    });
    const result = await dispatchWebhookEvent(
        event,
        {
            getDataFromDb: db.getDataFromDb,
            addItemToDb: db.addItemToDb,
            updateItemFromDb: db.updateItemFromDb,
            secureBroadcast: vi.fn(),
            models: {},
            authority: buildWebhookAuthority({ provider: "mercadopago", merchantAccount: account }, readDeps),
        },
        "mercadopago",
    );
    return { stage: "dispatched", result };
}

function seedPlatform(): Db {
    return makeDb({
        merchantAccounts: [{ ...systemAccount }, { ...tenantAccount }],
        subscriptions: [{
            _id: PLATFORM_SUB_ID,
            tenantId: SYSTEM_TENANT_ID,
            parent_id: "64b0000000000000000000a9",
            status: "active",
            price: 100,
            currency: "ARS",
            interval: "month",
            intervalCount: 1,
        }],
        transactions: [],
        invoices: [],
    });
}

beforeEach(() => {
    mpPaymentsByToken.clear();
    paymentGetCalls.length = 0;
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
});

// ==================== The attack ====================

describe("tenant-signed MercadoPago event targeting a platform subscription", () => {
    const attackBody = {
        type: "subscription_authorized_payment",
        data: { id: "5550001" },
        resource: { custom_id: `${TENANT_A}:x` },
    };

    it.each([
        ["approved (would renew the platform subscription)", "approved"],
        ["rejected (would suspend the platform subscription)", "rejected"],
    ])("%s via the tenant's own account is rejected with no writes", async (_label, status) => {
        const db = seedPlatform();
        givenMpPayment("a-token", makePayment({ status }));

        const outcome = await runMpWebhook({ db, accountParam: TENANT_A_ACCOUNT_ID, body: attackBody, signWith: "a-secret" });

        expect(outcome).toEqual({
            stage: "dispatched",
            result: expect.objectContaining({ status: "error", message: expect.stringContaining("not authorized") }),
        });
        // Fetched with the attacker's own credentials, then refused.
        expect(paymentGetCalls).toEqual([{ token: "a-token", id: "5550001" }]);
        expect(db.addItemToDb).not.toHaveBeenCalled();
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining("authority mismatch"),
            expect.objectContaining({
                merchantAccountId: TENANT_A_ACCOUNT_ID,
                accountOwnerTenantId: TENANT_A,
                claimedTenantId: SYSTEM_TENANT_ID,
            }),
        );
    });

    it("on the bare URL the body's custom_id no longer picks the account: verified with the system secret, so it fails", async () => {
        const db = seedPlatform();
        givenMpPayment("a-token", makePayment());

        const outcome = await runMpWebhook({ db, accountParam: null, body: attackBody, signWith: "a-secret" });

        expect(outcome).toEqual({ stage: "signature" });
        expect(paymentGetCalls).toHaveLength(0);
        expect(businessWrites(db)).toHaveLength(0);
    });

    it("an unknown or malformed ?account never falls back to another account", async () => {
        const db = seedPlatform();
        for (const accountParam of ["64b0000000000000000000ff", "{\"$ne\":null}", ""]) {
            expect(await runMpWebhook({ db, accountParam, body: attackBody, signWith: "sys-secret" })).toEqual({ stage: "account" });
        }
    });
});

// ==================== Legitimate flows ====================

describe("legitimate MercadoPago events", () => {
    it("system account: a platform renewal is processed in the system tenant", async () => {
        const db = seedPlatform();
        givenMpPayment("sys-token", makePayment());

        const outcome = await runMpWebhook({
            db,
            accountParam: null,
            body: { type: "subscription_authorized_payment", data: { id: "5550001" } },
            signWith: "sys-secret",
        });

        expect(outcome).toEqual({ stage: "dispatched", result: expect.objectContaining({ status: "processed" }) });
        expect(db.tables.transactions).toEqual([
            expect.objectContaining({ tenantId: SYSTEM_TENANT_ID, transactionId: "5550001", status: "paid" }),
        ]);
        expect(db.tables.subscriptions![0]).toEqual(expect.objectContaining({ currentPeriodEnd: expect.any(Date) }));
        expect(db.tables.webhookEvents).toEqual([
            expect.objectContaining({ providerEventId: "charge:5550001:5550001:approved:", resultStatus: "success" }),
        ]);
    });

    it("tenant account: a refund of that tenant's own payment is processed in that tenant only", async () => {
        const db = seedPlatform();
        db.tables.transactions!.push({
            _id: "64b0000000000000000000d1",
            tenantId: TENANT_A,
            provider: "mercadopago",
            transactionId: "7770001",
            invoiceId: TENANT_A_INVOICE_ID,
            status: "paid",
        });
        db.tables.invoices!.push({ _id: TENANT_A_INVOICE_ID, tenantId: TENANT_A, status: "paid" });
        givenMpPayment("a-token", makePayment({ id: 7770001, status: "refunded", external_reference: `${TENANT_A}:${TENANT_A_INVOICE_ID}` }));

        const outcome = await runMpWebhook({
            db,
            accountParam: TENANT_A_ACCOUNT_ID,
            body: { type: "payment", data: { id: "7770001" } },
            signWith: "a-secret",
        });

        expect(outcome).toEqual({ stage: "dispatched", result: expect.objectContaining({ status: "processed", invoiceStatus: "refunded" }) });
        for (const [args] of db.updateItemFromDb.mock.calls.filter(([a]) => a.category !== "webhookEvents")) {
            expect(args.filterValues).toEqual(expect.objectContaining({ tenantId: TENANT_A }));
        }
        expect(db.tables.invoices![0]).toEqual(expect.objectContaining({ status: "refunded" }));
    });

    it("tenant account: a refund whose stored transaction belongs to the system tenant is rejected", async () => {
        const db = seedPlatform();
        db.tables.transactions!.push({
            _id: "64b0000000000000000000d2",
            tenantId: SYSTEM_TENANT_ID,
            provider: "mercadopago",
            transactionId: "7770002",
            invoiceId: "64b0000000000000000000c2",
            status: "paid",
        });
        givenMpPayment("a-token", makePayment({ id: 7770002, status: "refunded", external_reference: `${TENANT_A}:x` }));

        const outcome = await runMpWebhook({
            db,
            accountParam: TENANT_A_ACCOUNT_ID,
            body: { type: "payment", data: { id: "7770002" } },
            signWith: "a-secret",
        });

        expect(outcome).toEqual({ stage: "dispatched", result: expect.objectContaining({ status: "error" }) });
        expect(businessWrites(db)).toHaveLength(0);
        expect(db.tables.webhookEvents).toEqual([expect.objectContaining({ resultStatus: "failed" })]);
    });
});

// ==================== Dedupe isolation ====================

describe("dedupe key is scoped to the verifying account", () => {
    it("a tenant account's event cannot pre-claim the system account's event with the same id", async () => {
        const db = seedPlatform();
        // Same payment id / status / timestamp on both accounts → same raw event id.
        givenMpPayment("a-token", makePayment({ external_reference: `${TENANT_A}:not-ours` }));
        givenMpPayment("sys-token", makePayment({ external_reference: `${SYSTEM_TENANT_ID}:${PLATFORM_SUB_ID}:proration` }));

        // Tenant account: an unrelated approved payment → ignored, but its claim is stored.
        const tenantOutcome = await runMpWebhook({
            db,
            accountParam: TENANT_A_ACCOUNT_ID,
            body: { type: "payment", data: { id: "5550001" } },
            signWith: "a-secret",
        });
        // System account: a platform payment with the same raw event id.
        const systemOutcome = await runMpWebhook({
            db,
            accountParam: null,
            body: { type: "payment", data: { id: "5550001" } },
            signWith: "sys-secret",
        });

        const rawId = `5550001:approved:${UPDATED_AT}`;
        expect(tenantOutcome).toEqual({ stage: "dispatched", result: expect.objectContaining({ status: "ignored" }) });
        expect(systemOutcome).toEqual({ stage: "dispatched", result: expect.objectContaining({ status: "processed" }) });
        expect(db.tables.webhookEvents!.map((r) => r.providerEventId)).toEqual([
            `acct:${TENANT_A_ACCOUNT_ID}:${rawId}`,
            rawId,
        ]);
    });

    it("scopeWebhookEventId keeps system keys bare and prefixes tenant-account keys", () => {
        const sys = systemOnlyWebhookAuthority("mercadopago", SYSTEM_TENANT_ID);
        const tenant = buildWebhookAuthority({ provider: "mercadopago", merchantAccount: tenantAccount }, { getDataFromDb: vi.fn(), models: {} });
        expect(scopeWebhookEventId("E1", sys, SYSTEM_TENANT_ID)).toBe("E1");
        expect(scopeWebhookEventId("E1", tenant, SYSTEM_TENANT_ID)).toBe(`acct:${TENANT_A_ACCOUNT_ID}:E1`);
    });
});

// ==================== Account resolution + PayPal ====================

describe("resolveWebhookMerchantAccount", () => {
    it("PayPal ignores ?account and always verifies with the system account", async () => {
        const getDataFromDb = mockGetDataFromDb(async () => [{ _id: "x", tenantId: SYSTEM_TENANT_ID, provider: "paypal" }]);

        await resolveWebhookMerchantAccount(
            { provider: "paypal", accountParam: TENANT_A_ACCOUNT_ID, systemTenantId: SYSTEM_TENANT_ID },
            { getDataFromDb, models: {} },
        );

        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { tenantId: SYSTEM_TENANT_ID, provider: "paypal", status: "connected" } }),
        );
    });

    describe("more than one connected system account (e.g. PayPal sandbox + live)", () => {
        const sandbox = { _id: "64b0000000000000000000a1", tenantId: SYSTEM_TENANT_ID, provider: "paypal", mode: "sandbox" };
        const live = { _id: "64b0000000000000000000a2", tenantId: SYSTEM_TENANT_ID, provider: "paypal", mode: "live" };

        it.each(["paypal", "mercadopago"])("%s: fails closed with a clear error instead of picking one", async (provider) => {
            const error = vi.spyOn(console, "error").mockImplementation(() => {});
            const getDataFromDb = mockGetDataFromDb(async () => [sandbox, live]);

            const res = await resolveWebhookMerchantAccount(
                { provider, accountParam: null, systemTenantId: SYSTEM_TENANT_ID },
                { getDataFromDb, models: {} },
            );

            expect(res).toEqual({ account: null, reason: "ambiguous_account" });
            expect(getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ limit: 2 }));
            expect(error).toHaveBeenCalledWith(
                expect.stringContaining("More than one connected merchant account"),
                expect.objectContaining({ tenantId: SYSTEM_TENANT_ID, provider }),
            );
            error.mockRestore();
        });

        it("resolves the single connected account", async () => {
            const res = await resolveWebhookMerchantAccount(
                { provider: "paypal", accountParam: null, systemTenantId: SYSTEM_TENANT_ID },
                { getDataFromDb: mockGetDataFromDb(async () => [live]), models: {} },
            );
            expect(res).toEqual({ account: live });
        });
    });

    it("MercadoPago ?account is looked up by id, provider and connected status only", async () => {
        const getDataFromDb = mockGetDataFromDb(async () => [tenantAccount]);

        const res = await resolveWebhookMerchantAccount(
            { provider: "mercadopago", accountParam: TENANT_A_ACCOUNT_ID, systemTenantId: SYSTEM_TENANT_ID },
            { getDataFromDb, models: {} },
        );

        expect(res.account).toBe(tenantAccount);
        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: TENANT_A_ACCOUNT_ID, provider: "mercadopago", status: "connected" } }),
        );
    });
});

describe("PayPal authority (platform REST app)", () => {
    const platformPayPal: WebhookMerchantAccount = {
        _id: SYSTEM_ACCOUNT_ID,
        tenantId: SYSTEM_TENANT_ID,
        provider: "paypal",
        mode: "live",
        credentials: { pp_client_id: "platform-app" },
    };
    const authorityWith = (tenantAccount: WebhookMerchantAccount | null) =>
        buildWebhookAuthority(
            { provider: "paypal", merchantAccount: platformPayPal },
            { getDataFromDb: mockGetDataFromDb(async () => (tenantAccount ? [tenantAccount] : [])), models: {} },
        );
    const tenantPayPal = (credentials: MerchantAccountCredentials, mode: "live" | "sandbox" = "live"): WebhookMerchantAccount => ({
        _id: TENANT_A_ACCOUNT_ID, tenantId: TENANT_A, provider: "paypal", mode, credentials,
    });

    it("affects the system tenant", async () => {
        expect(await authorityWith(null).canAffectTenant(SYSTEM_TENANT_ID)).toBe(true);
    });
    it("affects a tenant whose connected PayPal account is on the same app and mode", async () => {
        expect(await authorityWith(tenantPayPal({ pp_client_id: "platform-app" })).canAffectTenant(TENANT_A)).toBe(true);
    });
    it.each([
        ["no connected PayPal account", null],
        ["a different REST app", tenantPayPal({ pp_client_id: "tenant-app" })],
        ["the same app in another mode", tenantPayPal({ pp_client_id: "platform-app" }, "sandbox")],
        ["an empty client id", tenantPayPal({ pp_client_id: "" })],
    ])("does not affect a tenant with %s", async (_label, account) => {
        expect(await authorityWith(account).canAffectTenant(TENANT_A)).toBe(false);
    });
    it("does not affect a tenant with two connected PayPal accounts (ambiguous mode, fails closed)", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const authority = buildWebhookAuthority(
            { provider: "paypal", merchantAccount: platformPayPal },
            {
                getDataFromDb: mockGetDataFromDb(async () => [
                    tenantPayPal({ pp_client_id: "platform-app" }, "sandbox"),
                    tenantPayPal({ pp_client_id: "platform-app" }, "live"),
                ]),
                models: {},
            },
        );

        expect(await authority.canAffectTenant(TENANT_A)).toBe(false);
        expect(error).toHaveBeenCalled();
        error.mockRestore();
    });
    it("never matches a non-ObjectId tenant", async () => {
        expect(await authorityWith(tenantPayPal({ pp_client_id: "platform-app" })).canAffectTenant("abc")).toBe(false);
    });
});
