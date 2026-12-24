import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { assertTenantActive } from "@moix197/helpers/src/tenantGuard";

// Payment-integrity contract of the checkout / capture / subscription routes:
// charge amounts come from the server-side invoice, settled invoices are never
// charged again, and only active (system) plans can be bought.

const TENANT = "64b000000000000000000001";
const SYSTEM_TENANT = "64b000000000000000000009";
const PLAN_ID = "64b0000000000000000000a1";
const MA_ID = "64b0000000000000000000b1";
const INVOICE_ID = "64b0000000000000000000c1";
const CONTACT_ID = "64b0000000000000000000d1";

const ctx = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const db = vi.hoisted(() => ({
    getDataFromDb: vi.fn(),
    addItemToDb: vi.fn(),
    updateItemFromDb: vi.fn(),
    deleteItemFromDb: vi.fn(),
    isDuplicateKeyError: (error: unknown) => (error as { code?: number } | null)?.code === 11000,
}));
const provider = vi.hoisted(() => ({
    capturePayment: vi.fn(),
    createOneTimePayment: vi.fn(),
    createSubscriptionPlan: vi.fn(),
    createSubscription: vi.fn(),
}));
const payments = vi.hoisted(() => ({
    processPaymentWebhook: vi.fn(),
    findOrCreatePaymentContact: vi.fn(),
    findOrCreatePaymentInvoice: vi.fn(),
    findOrReturnExistingPaymentSession: vi.fn(),
    calculateProratedCharge: vi.fn(),
    calculatePeriodEnd: vi.fn(() => new Date("2030-01-01")),
    expireAwaitingCheckoutSubscriptions: vi.fn(async () => 0),
    ensurePaymentIndexes: vi.fn(async (): Promise<void> => undefined),
    saveProviderSubscription: vi.fn(async () => true),
}));

vi.mock("@/lib/customApiHandler", async () => {
    const { apiHandler } = await import("@moix197/next-server/src/api/handlers/handler");
    return {
        customApiHandler: (handlers: Parameters<typeof apiHandler>[0]) => apiHandler(handlers),
    };
});
vi.mock("@moix197/next-server", async () => ({
    getRequestContext: () => ctx.current,
    UserFacingError: (await import("@moix197/next-server/src/api/handlers/UserFacingError")).UserFacingError,
}));
vi.mock("@moix197/helpers", async () => ({
    ...(await import("@moix197/helpers/src/utils")),
    ...(await import("@moix197/helpers/src/types/statusTypes")),
    ...(await import("@moix197/helpers/src/objectId")),
    ...(await import("@moix197/helpers/src/providerCurrencyHelpers")),
    ...(await import("@moix197/helpers/src/paymentRedirectUrl")),
    ...(await import("@moix197/helpers/src/configHelpers/defineCategoryConfig")),
    ...(await import("@moix197/helpers/src/configHelpers/readFormFields")),
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/config/configs", async () => {
    const checkoutSessions = (await import("@/data/config/checkoutSessions")).default;
    return { getConfigByCategory: () => ({ checkoutSessions }) };
});
vi.mock("@moix197/db/server", () => db);
vi.mock("@moix197/payments/server", async () => {
    const status = await import("@moix197/payments/src/helpers/invoiceStatus");
    const checkoutParent = await import("@moix197/payments/src/helpers/checkoutParent");
    const writeMatched = await import("@moix197/payments/src/helpers/assertWriteMatched");
    const indexGate = await import("@moix197/payments/src/helpers/paymentIndexGate");
    return {
        ...payments,
        PaymentIndexesUnavailableError: indexGate.PaymentIndexesUnavailableError,
        assertWriteMatched: writeMatched.assertWriteMatched,
        assertInvoiceChargeable: status.assertInvoiceChargeable,
        resolveCheckoutParent: checkoutParent.resolveCheckoutParent,
        providerRegistry: { resolve: () => () => provider },
    };
});

import { POST as capturePOST } from "../app/api/payments/capture/route";
import { POST as checkoutPOST } from "../app/api/payments/checkout/route";
import { POST as subscriptionPOST } from "../app/api/payments/subscription/route";

const post = (handler: (req: Request) => Promise<Response>, body: unknown) => {
    ctx.current = {
        body,
        userTenant: { tenantId: { _id: TENANT, industry: null } },
        userToken: { name: "U", email: "u@example.com" },
        tenantId: TENANT,
    };
    return handler(
        new Request("http://localhost/api/payments/x", {
            method: "POST",
            body: JSON.stringify(body),
        }),
    );
};

/** Route getDataFromDb calls by category. */
const routeDb = (byCategory: Record<string, unknown[]>) =>
    db.getDataFromDb.mockImplementation(
        async ({ category }: { category: string }) => byCategory[category] ?? [],
    );

const makeInvoice = (overrides: Record<string, unknown> = {}) => ({
    _id: INVOICE_ID,
    tenantId: TENANT,
    status: "pending",
    amountDue: 57,
    currency: "USD",
    payerCustomerId: CONTACT_ID,
    billToEmail: "u@example.com",
    ...overrides,
});
const merchantAccount = { _id: MA_ID, provider: "paypal", status: "connected" };

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SYSTEM_TENANT_ID", SYSTEM_TENANT);
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("POST /api/payments/capture", () => {
    const session = { _id: "s1", provider: "paypal", targetId: INVOICE_ID, merchantAccountId: MA_ID };

    it.each(["paid", "void", "refunded"])(
        "refuses to capture for a %s invoice and never calls the provider",
        async (status) => {
            routeDb({
                checkoutSessions: [session],
                invoices: [makeInvoice({ status })],
                merchantAccounts: [merchantAccount],
            });

            const res = await post(capturePOST, { orderId: "ORDER-1" });

            expect((await res.json()).err).toBe(true);
            expect(provider.capturePayment).not.toHaveBeenCalled();
            expect(payments.processPaymentWebhook).not.toHaveBeenCalled();
        },
    );

    it("delegates bookkeeping (sufficiency + sticky paid) to processPaymentWebhook", async () => {
        routeDb({
            checkoutSessions: [session],
            invoices: [makeInvoice()],
            merchantAccounts: [merchantAccount],
        });
        provider.capturePayment.mockResolvedValue({
            captureId: "CAP-1",
            status: "paid",
            amount: 57,
            currency: "USD",
        });
        payments.processPaymentWebhook.mockResolvedValue({
            transaction: { _id: "txn1" },
            invoiceStatus: "paid",
        });

        const res = await post(capturePOST, { orderId: "ORDER-1" });
        const json = await res.json();

        expect(json.data).toEqual({ transactionId: "txn1", invoiceStatus: "paid", captureId: "CAP-1" });
        expect(payments.processPaymentWebhook).toHaveBeenCalledWith(
            expect.objectContaining({
                tenantId: TENANT,
                invoiceId: INVOICE_ID,
                captureId: "CAP-1",
                amount: 57,
                currency: "USD",
                status: "paid",
            }),
            expect.anything(),
        );
        // No direct invoice writes from the route
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("does not capture a second order while an earlier capture is pending", async () => {
        routeDb({
            checkoutSessions: [session],
            invoices: [makeInvoice()],
            merchantAccounts: [merchantAccount],
            transactions: [{ _id: "txn0", status: "pending" }],
        });

        const json = await (await post(capturePOST, { orderId: "ORDER-2" })).json();

        expect(json).toMatchObject({ err: true, message: expect.stringContaining("being processed") });
        expect(provider.capturePayment).not.toHaveBeenCalled();
        expect(db.getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({
            category: "transactions",
            // Not forever: an answer from PayPal may never reach a workspace with its own account
            data: { tenantId: TENANT, invoiceId: INVOICE_ID, status: "pending", createdAt: { $gte: expect.any(Date) } },
        }));
    });

    it.each([
        ["failed", "void", true, "not completed"],
        ["pending", "pending", false, "not confirmed yet"],
        // Short: captured, but it does not cover the invoice
        ["paid", "pending", false, "not confirmed yet"],
        ["paid", "paid", false, "captured successfully"],
    ])("a %s capture that leaves the invoice %s says so", async (status, invoiceStatus, err, message) => {
        routeDb({ checkoutSessions: [session], invoices: [makeInvoice()], merchantAccounts: [merchantAccount] });
        provider.capturePayment.mockResolvedValue({ captureId: "CAP-1", status, amount: 57, currency: "USD" });
        payments.processPaymentWebhook.mockResolvedValue({ transaction: { _id: "txn1" }, invoiceStatus });

        const json = await (await post(capturePOST, { orderId: "ORDER-1" })).json();

        expect(Boolean(json.err)).toBe(err);
        expect(json.message).toContain(message);
        expect(payments.processPaymentWebhook).toHaveBeenCalledTimes(1);
    });

    it("rejects a non-string orderId before any DB read", async () => {
        const res = await post(capturePOST, { orderId: { $ne: null } });

        expect((await res.json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });
});

describe("POST /api/payments/checkout", () => {
    const plan = { _id: PLAN_ID, name: "Pack", price: 10, totalPrice: 10, currency: "USD", interval: "once" };
    const body = { planId: PLAN_ID, merchantAccountId: MA_ID, invoiceId: INVOICE_ID };

    beforeEach(() => {
        payments.findOrCreatePaymentContact.mockResolvedValue({ _id: CONTACT_ID, email: "u@example.com" });
        provider.createOneTimePayment.mockResolvedValue({
            sessionId: "ORDER-9",
            providerSessionId: "ORDER-9",
            approvalUrl: "https://paypal.test/approve",
        });
        db.addItemToDb.mockResolvedValue({ _id: "cs1" });
    });

    it("charges the server-side invoice amount, not the plan price", async () => {
        routeDb({ plans: [plan], merchantAccounts: [merchantAccount] });
        payments.findOrCreatePaymentInvoice.mockResolvedValue(makeInvoice({ amountDue: 57, currency: "usd" }));

        const res = await post(checkoutPOST, body);

        expect((await res.json()).err).toBeFalsy();
        expect(provider.createOneTimePayment).toHaveBeenCalledWith(
            expect.objectContaining({ amount: 57, currency: "USD", invoiceId: INVOICE_ID }),
        );
        expect(db.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
                data: expect.objectContaining({ amount: 57, currency: "USD" }),
            }),
        );
    });

    it("only looks up active plans (validated planId reaches the query)", async () => {
        routeDb({ plans: [plan], merchantAccounts: [merchantAccount] });
        payments.findOrCreatePaymentInvoice.mockResolvedValue(makeInvoice());

        await post(checkoutPOST, body);

        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "plans",
                data: { _id: PLAN_ID, tenantId: TENANT, status: "active" },
            }),
        );
    });

    it("expires a stale pending checkout session pinned to the caller's tenant", async () => {
        const stale = { _id: "cs-stale", tenantId: TENANT, status: "pending", expiresAt: new Date(0) };
        routeDb({
            plans: [plan],
            merchantAccounts: [merchantAccount],
            invoices: [makeInvoice()],
            checkoutSessions: [stale],
        });
        payments.findOrCreatePaymentInvoice.mockResolvedValue(makeInvoice());

        await post(checkoutPOST, { planId: PLAN_ID, merchantAccountId: MA_ID });

        expect(db.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
                id: "cs-stale",
                data: { status: "expired" },
                filterValues: { tenantId: TENANT },
            }),
        );
    });

    it("never creates a provider order when the invoice is already settled", async () => {
        routeDb({ plans: [plan], merchantAccounts: [merchantAccount] });
        payments.findOrCreatePaymentInvoice.mockRejectedValue(
            new Error("This invoice is already settled and cannot be charged"),
        );

        const res = await post(checkoutPOST, body);

        expect((await res.json()).err).toBe(true);
        expect(provider.createOneTimePayment).not.toHaveBeenCalled();
    });

    it("rejects non-ObjectId ids before any DB read", async () => {
        const res = await post(checkoutPOST, { ...body, invoiceId: "not-an-id" });

        expect((await res.json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });

    it.each([
        ["a platform Subscription", { parentModel: "Subscription", parentId: "64b0000000000000000000e1" }],
        ["a Tenant", { parentModel: "Tenant", parentId: TENANT }],
        ["an operator parentId", { parentModel: "Repair", parentId: { $ne: null } }],
        ["another plan as Plan parent", { parentModel: "Plan", parentId: "64b0000000000000000000e2" }],
    ])("rejects %s as checkout parent before any DB read or provider call", async (_l, extra) => {
        const res = await post(checkoutPOST, { planId: PLAN_ID, merchantAccountId: MA_ID, ...extra });

        expect(await res.json()).toEqual(
            expect.objectContaining({ err: true, message: "This item cannot be paid through checkout" }),
        );
        expect(db.getDataFromDb).not.toHaveBeenCalled();
        expect(payments.findOrCreatePaymentInvoice).not.toHaveBeenCalled();
        expect(provider.createOneTimePayment).not.toHaveBeenCalled();
    });

    it("rejects a parent record that is not in the caller's tenant", async () => {
        routeDb({ plans: [plan], merchantAccounts: [merchantAccount], repairs: [] });
        const foreignRepair = "64b0000000000000000000e3";

        const res = await post(checkoutPOST, {
            planId: PLAN_ID,
            merchantAccountId: MA_ID,
            parentModel: "Repair",
            parentId: foreignRepair,
        });

        expect((await res.json()).err).toBe(true);
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "repairs",
                data: { _id: foreignRepair, tenantId: TENANT },
            }),
        );
        expect(payments.findOrCreatePaymentInvoice).not.toHaveBeenCalled();
        expect(provider.createOneTimePayment).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
    });

    it("bills the caller's own tenant record with the validated parent", async () => {
        const project = "64b0000000000000000000e4";
        routeDb({ plans: [plan], merchantAccounts: [merchantAccount], repairs: [{ _id: project }] });
        payments.findOrCreatePaymentInvoice.mockResolvedValue(makeInvoice());

        const res = await post(checkoutPOST, {
            planId: PLAN_ID,
            merchantAccountId: MA_ID,
            parentModel: "Repair",
            parentId: project,
        });

        expect((await res.json()).err).toBeFalsy();
        expect(payments.findOrCreatePaymentInvoice).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: TENANT, parentModel: "Repair", parentId: project }),
        );
        expect(provider.createOneTimePayment).toHaveBeenCalled();
    });

    it("bills a record of the app's own category, only when it is in the caller's tenant", async () => {
        const repair = "64b0000000000000000000e5";
        const request = { planId: PLAN_ID, merchantAccountId: MA_ID, parentModel: "Repair", parentId: repair };
        routeDb({ plans: [plan], merchantAccounts: [merchantAccount], repairs: [] });

        expect((await (await post(checkoutPOST, request)).json()).err).toBe(true);
        expect(payments.findOrCreatePaymentInvoice).not.toHaveBeenCalled();
        expect(provider.createOneTimePayment).not.toHaveBeenCalled();

        routeDb({ plans: [plan], merchantAccounts: [merchantAccount], repairs: [{ _id: repair }] });
        payments.findOrCreatePaymentInvoice.mockResolvedValue(makeInvoice());

        expect((await (await post(checkoutPOST, request)).json()).err).toBeFalsy();
        expect(db.getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ category: "repairs", data: { _id: repair, tenantId: TENANT } }));
        expect(payments.findOrCreatePaymentInvoice).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: TENANT, parentModel: "Repair", parentId: repair, appParents: { Repair: "repairs" } }),
        );
    });

    it("defaults the invoice parent to the plan being charged", async () => {
        routeDb({ plans: [plan], merchantAccounts: [merchantAccount] });
        payments.findOrCreatePaymentInvoice.mockResolvedValue(makeInvoice());

        await post(checkoutPOST, { planId: PLAN_ID, merchantAccountId: MA_ID });

        expect(payments.findOrCreatePaymentInvoice).toHaveBeenCalledWith(
            expect.objectContaining({ parentModel: "Plan", parentId: PLAN_ID }),
        );
    });
});

describe("POST /api/payments/subscription (M10)", () => {
    it("only accepts active system plans", async () => {
        routeDb({ tenants: [{ _id: TENANT }], plans: [] });

        const res = await post(subscriptionPOST, {
            newPlanId: PLAN_ID,
            merchantAccountId: MA_ID,
            activeTenant: { _id: TENANT },
        });

        expect(await res.json()).toEqual(
            expect.objectContaining({ err: true, message: "Plan not found in system" }),
        );
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "plans",
                data: {
                    _id: PLAN_ID,
                    tenantId: SYSTEM_TENANT,
                    ownerType: "system",
                    status: "active",
                },
            }),
        );
        expect(db.addItemToDb).not.toHaveBeenCalled();
        expect(provider.createSubscription).not.toHaveBeenCalled();
    });
});

describe("POST /api/payments/subscription payer email", () => {
    it("rejects a session without email before any write or provider call", async () => {
        routeDb({
            tenants: [{ _id: TENANT }],
            plans: [{ _id: PLAN_ID, name: "Pro", price: 10, currency: "USD", interval: "month" }],
            merchantAccounts: [merchantAccount],
        });
        const body = { newPlanId: PLAN_ID, merchantAccountId: MA_ID, activeTenant: { _id: TENANT } };
        ctx.current = {
            body,
            userTenant: { tenantId: { _id: TENANT, industry: null } },
            userToken: { name: "U", email: null },
            tenantId: TENANT,
        };

        payments.findOrReturnExistingPaymentSession.mockResolvedValue({
            shouldCreateNew: true,
            existingSession: { id: "64b0000000000000000000e1", status: "expired" },
        });

        const res = await subscriptionPOST(
            new Request("http://localhost/api/payments/x", { method: "POST", body: JSON.stringify(body) }),
        );

        expect(await res.json()).toEqual(
            expect.objectContaining({ err: true, message: expect.stringContaining("no email address") }),
        );
        // Rejected before the expired checkout session is touched.
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
        expect(provider.createSubscription).not.toHaveBeenCalled();
    });
});

describe("POST /api/payments/subscription upgrade", () => {
    it("records meta.proratedAmount before the provider subscription exists", async () => {
        const NEW_SUB = "64b0000000000000000000f3";
        db.getDataFromDb.mockImplementation(
            async ({ category, data }: { category: string; data: { status?: unknown; planId?: unknown } }) => {
                if (category === "tenants") return [{ _id: TENANT }];
                if (category === "plans") return [{ _id: PLAN_ID, name: "Pro", price: 30, currency: "USD", interval: "month" }];
                if (category === "merchantAccounts") return [merchantAccount];
                if (category === "subscriptions" && data.status === "active" && !data.planId) {
                    return [{
                        _id: "64b0000000000000000000f1",
                        tenantId: SYSTEM_TENANT,
                        status: "active",
                        price: 10,
                        currentPeriodStart: new Date("2030-05-01T00:00:00Z"),
                        currentPeriodEnd: new Date("2030-06-01T00:00:00Z"),
                    }];
                }
                return [];
            },
        );
        vi.stubEnv("PAYMENTS_PUBLIC_BASE_URL", "https://app.example.com");
        payments.findOrReturnExistingPaymentSession.mockResolvedValue(null);
        payments.calculateProratedCharge.mockReturnValue({ proratedAmount: 12, daysRemaining: 15, totalDays: 30 });
        db.addItemToDb.mockResolvedValue({ _id: NEW_SUB, price: 30, currency: "USD" });
        provider.createSubscriptionPlan.mockResolvedValue({ billingPlanId: "P-1" });
        provider.createSubscription.mockResolvedValue({ subscriptionId: "I-1", approvalUrl: "https://p.test" });

        const json = await (await post(subscriptionPOST, {
            newPlanId: PLAN_ID,
            merchantAccountId: MA_ID,
            activeTenant: { _id: TENANT },
        })).json();

        expect(json.err).toBeFalsy();
        const metaCall = db.updateItemFromDb.mock.calls.findIndex(
            ([arg]: unknown[]) =>
                readProperty(arg, "id") === NEW_SUB && readProperty(readProperty(arg, "data"), "meta") !== undefined,
        );
        expect(metaCall).toBeGreaterThanOrEqual(0);
        expect(db.updateItemFromDb.mock.invocationCallOrder[metaCall]).toBeLessThan(
            provider.createSubscription.mock.invocationCallOrder[0]!,
        );
        // The insert result has no meta: the response uses the computed proration.
        expect(json.message).toBe("Upgrade initiated. Prorated amount: USD 12.00 for 15 days remaining.");
        expect(json.data.proration).toEqual({ proratedAmount: 12, daysRemaining: 15, totalDays: 30 });
        // A scheduled paid plan still awaiting checkout is replaced by this checkout, before the insert.
        expect(payments.expireAwaitingCheckoutSubscriptions).toHaveBeenCalledWith(
            expect.objectContaining({ systemTenantId: SYSTEM_TENANT, parentId: TENANT }),
            expect.any(Object),
        );
        expect(payments.expireAwaitingCheckoutSubscriptions.mock.invocationCallOrder[0]).toBeLessThan(
            db.addItemToDb.mock.invocationCallOrder[0]!,
        );
    });
});

// A lapsed subscription pauses the tenant (read-only: assertTenantActive
// blocks the generic CRUD writes), but its owner must still be able to pay.
describe("a paused (read-only) tenant can still check out and pay", () => {
    const pausedContext = (body: unknown) => {
        ctx.current = {
            body,
            userTenant: { tenantId: { _id: TENANT, industry: null, status: "paused" } },
            userToken: { name: "U", email: "u@example.com" },
            tenantId: TENANT,
        };
    };
    const postPaused = (handler: (req: Request) => Promise<Response>, body: unknown) => {
        pausedContext(body);
        return handler(new Request("http://localhost/api/payments/x", { method: "POST", body: JSON.stringify(body) }));
    };

    it("the generic CRUD gate does block the same caller (sanity)", () => {
        pausedContext({});
        expect(() => assertTenantActive(ctx.current.userTenant as Parameters<typeof assertTenantActive>[0], "tasks", [])).toThrow(/frozen/);
    });

    it("POST /api/payments/subscription creates the plan checkout", async () => {
        const NEW_SUB = "64b0000000000000000000f4";
        db.getDataFromDb.mockImplementation(async ({ category }: { category: string }) => {
            if (category === "tenants") return [{ _id: TENANT, status: "paused" }];
            if (category === "plans") return [{ _id: PLAN_ID, name: "Pro", price: 30, currency: "USD", interval: "month" }];
            if (category === "merchantAccounts") return [merchantAccount];
            return [];
        });
        vi.stubEnv("PAYMENTS_PUBLIC_BASE_URL", "https://app.example.com");
        payments.findOrReturnExistingPaymentSession.mockResolvedValue(null);
        db.addItemToDb.mockResolvedValue({ _id: NEW_SUB, price: 30, currency: "USD" });
        provider.createSubscriptionPlan.mockResolvedValue({ billingPlanId: "P-1" });
        provider.createSubscription.mockResolvedValue({ subscriptionId: "I-1", approvalUrl: "https://p.test" });

        const json = await (await postPaused(subscriptionPOST, { newPlanId: PLAN_ID, merchantAccountId: MA_ID, activeTenant: { _id: TENANT } })).json();

        expect(json.err).toBeFalsy();
        expect(provider.createSubscription).toHaveBeenCalledTimes(1);
        expect(json.data).toEqual(expect.objectContaining({ approvalUrl: "https://p.test" }));
        // The provider's id is stored on the row before the checkout session, and never answered.
        expect(payments.saveProviderSubscription).toHaveBeenCalledWith(
            NEW_SUB,
            { provider: "paypal", id: "I-1", merchantAccountId: MA_ID },
            expect.objectContaining({ systemTenantId: SYSTEM_TENANT }),
        );
        expect(json.data.subscriptionId).toBe(NEW_SUB);
        expect(JSON.stringify(json)).not.toContain("I-1");
    });

    it.each([
        ["the id could not be stored", "I-1", false],
        ["the provider returned no id", "", true],
    ])("POST /api/payments/subscription opens no checkout when %s", async (_label, providerId, stored) => {
        const NEW_SUB = "64b0000000000000000000f4";
        routeDb({
            tenants: [{ _id: TENANT }],
            plans: [{ _id: PLAN_ID, name: "Pro", price: 30, currency: "USD", interval: "month" }],
            merchantAccounts: [merchantAccount],
        });
        vi.stubEnv("PAYMENTS_PUBLIC_BASE_URL", "https://app.example.com");
        payments.findOrReturnExistingPaymentSession.mockResolvedValue(null);
        payments.saveProviderSubscription.mockResolvedValueOnce(stored);
        db.addItemToDb.mockResolvedValue({ _id: NEW_SUB, price: 30, currency: "USD" });
        provider.createSubscriptionPlan.mockResolvedValue({ billingPlanId: "P-1" });
        provider.createSubscription.mockResolvedValue({ subscriptionId: providerId, approvalUrl: "https://p.test" });

        const json = await (await post(subscriptionPOST, { newPlanId: PLAN_ID, merchantAccountId: MA_ID, activeTenant: { _id: TENANT } })).json();

        expect(json.err).toBe(true);
        expect(json.data?.approvalUrl).toBeUndefined();
        expect(db.addItemToDb).not.toHaveBeenCalledWith(expect.objectContaining({ category: "checkoutSessions" }));
        expect(db.deleteItemFromDb).toHaveBeenCalledWith(expect.objectContaining({ category: "subscriptions", id: NEW_SUB }));
        payments.saveProviderSubscription.mockReset().mockResolvedValue(true);
    });

    it("POST /api/payments/checkout creates the provider order", async () => {
        routeDb({ plans: [{ _id: PLAN_ID, name: "Pack", price: 10, currency: "USD", interval: "once" }], merchantAccounts: [merchantAccount] });
        payments.findOrCreatePaymentContact.mockResolvedValue({ _id: CONTACT_ID, email: "u@example.com" });
        payments.findOrCreatePaymentInvoice.mockResolvedValue(makeInvoice());
        provider.createOneTimePayment.mockResolvedValue({ sessionId: "ORDER-9", providerSessionId: "ORDER-9", approvalUrl: "https://paypal.test/approve" });
        db.addItemToDb.mockResolvedValue({ _id: "cs1" });

        const res = await postPaused(checkoutPOST, { planId: PLAN_ID, merchantAccountId: MA_ID, invoiceId: INVOICE_ID });

        expect((await res.json()).err).toBeFalsy();
        expect(provider.createOneTimePayment).toHaveBeenCalledTimes(1);
    });

    it("POST /api/payments/capture records the payment", async () => {
        routeDb({
            checkoutSessions: [{ _id: "s1", provider: "paypal", targetId: INVOICE_ID, merchantAccountId: MA_ID }],
            invoices: [makeInvoice()],
            merchantAccounts: [merchantAccount],
        });
        provider.capturePayment.mockResolvedValue({ captureId: "CAP-1", status: "paid", amount: 57, currency: "USD" });
        payments.processPaymentWebhook.mockResolvedValue({ transaction: { _id: "txn1" }, invoiceStatus: "paid" });

        const json = await (await postPaused(capturePOST, { orderId: "ORDER-1" })).json();

        expect(json.err).toBeFalsy();
        expect(payments.processPaymentWebhook).toHaveBeenCalledTimes(1);
    });
});

// There is no billing yet for changing a paid plan between monthly and yearly.
describe("POST /api/payments/subscription billing period switch", () => {
    const makeActive = (overrides: Record<string, unknown> = {}) => ({
        _id: "64b0000000000000000000f1",
        tenantId: SYSTEM_TENANT,
        status: "active",
        price: 20,
        interval: "month",
        intervalCount: 1,
        currentPeriodStart: new Date("2030-05-01T00:00:00Z"),
        currentPeriodEnd: new Date("2030-06-01T00:00:00Z"),
        ...overrides,
    });
    const route = (active: unknown[], plan: Record<string, unknown>, providerName = "paypal") => {
        db.getDataFromDb.mockImplementation(
            async ({ category, data }: { category: string; data: { status?: unknown; planId?: unknown } }) => {
                if (category === "tenants") return [{ _id: TENANT }];
                if (category === "plans") return [{ _id: PLAN_ID, name: "Target", currency: "USD", ...plan }];
                if (category === "merchantAccounts") {
                    return [{ ...merchantAccount, provider: providerName, supportedCurrencies: ["USD"] }];
                }
                return category === "subscriptions" && data.status === "active" && !data.planId ? active : [];
            },
        );
        vi.stubEnv("PAYMENTS_PUBLIC_BASE_URL", "https://app.example.com");
        payments.findOrReturnExistingPaymentSession.mockResolvedValue(null);
        payments.calculateProratedCharge.mockReturnValue({ proratedAmount: 12, daysRemaining: 15, totalDays: 30 });
        db.addItemToDb.mockResolvedValue({ _id: "64b0000000000000000000f3", price: 30, currency: "USD" });
        provider.createSubscriptionPlan.mockResolvedValue({ billingPlanId: "P-1" });
        provider.createSubscription.mockResolvedValue({ subscriptionId: "I-1", approvalUrl: "https://p.test" });
        return post(subscriptionPOST, { newPlanId: PLAN_ID, merchantAccountId: MA_ID, activeTenant: { _id: TENANT } });
    };

    beforeEach(() => {
        db.addItemToDb.mockReset();
        db.updateItemFromDb.mockReset();
    });

    describe.each(["paypal", "mercadopago"])("%s", (providerName) => {
        it.each([
            ["monthly to a dearer yearly plan", makeActive(), { price: 200, interval: "year" }],
            ["monthly to a cheaper yearly plan", makeActive(), { price: 10, interval: "year" }],
            ["monthly to a yearly plan of the same price", makeActive(), { price: 20, interval: "year" }],
            ["yearly to monthly", makeActive({ price: 200, interval: "year" }), { price: 20, interval: "month" }],
            ["every month to every 12 months", makeActive(), { price: 200, interval: "month", intervalCount: 12 }],
        ])("refuses %s before any write or provider call", async (_label, active, plan) => {
            const res = await route([active], plan, providerName);

            expect(res.status).toBe(409);
            expect(await res.json()).toEqual(
                expect.objectContaining({ err: true, message: expect.stringContaining("isn't available yet") }),
            );
            expect(db.addItemToDb).not.toHaveBeenCalled();
            expect(db.updateItemFromDb).not.toHaveBeenCalled();
            expect(provider.createSubscriptionPlan).not.toHaveBeenCalled();
            expect(provider.createSubscription).not.toHaveBeenCalled();
        });

        it.each([
            ["an upgrade with the same period", [makeActive({ price: 200, interval: "year" })], { price: 300, interval: "year" }],
            ["a free plan to a yearly one", [makeActive({ price: 0, interval: "unlimited" })], { price: 200, interval: "year" }],
            ["no active plan to a yearly one", [], { price: 200, interval: "year" }],
        ])("still opens the checkout for %s", async (_label, active, plan) => {
            const json = await (await route(active, plan, providerName)).json();

            expect(json.err).toBeFalsy();
            expect(provider.createSubscription).toHaveBeenCalledTimes(1);
        });
    });

    it.each([
        ["going back to the free plan", { price: 0, interval: "unlimited" }],
        ["a cheaper plan with the same period", { price: 5, interval: "month" }],
    ])("still schedules %s", async (_label, plan) => {
        const json = await (await route([makeActive()], plan)).json();

        expect(json.err).toBeFalsy();
        expect(json.data.scheduledDate).toBeTruthy();
    });
});

describe("POST /api/payments/subscription downgrade", () => {
    const CURRENT_ID = "64b0000000000000000000f1";
    const SCHEDULED_ID = "64b0000000000000000000f2";
    const periodEnd = new Date("2030-06-01T00:00:00Z");
    const cheapPlan = { _id: PLAN_ID, name: "Basic", price: 5, currency: "USD", interval: "month" };
    const makeActiveSubscription = (overrides: Record<string, unknown> = {}) => ({
        _id: CURRENT_ID,
        tenantId: SYSTEM_TENANT,
        parent_id: TENANT,
        status: "active",
        price: 20,
        currentPeriodStart: new Date("2030-05-01T00:00:00Z"),
        currentPeriodEnd: periodEnd,
        ...overrides,
    });
    const body = { newPlanId: PLAN_ID, activeTenant: { _id: TENANT } };

    beforeEach(() => {
        db.addItemToDb.mockReset();
        db.updateItemFromDb.mockReset();
    });

    /** Subscriptions queries are told apart by the status filter. */
    const routeSubscriptions = (active: unknown[], scheduled: unknown[]) =>
        db.getDataFromDb.mockImplementation(
            async ({ category, data }: { category: string; data: { status?: unknown } }) => {
                if (category === "tenants") return [{ _id: TENANT }];
                if (category === "plans") return [cheapPlan];
                if (category !== "subscriptions") return [];
                if (data.status === "active") return active;
                if (data.status === "scheduled") return scheduled;
                return [];
            },
        );

    it("rejects before any write when the active subscription has no currentPeriodEnd", async () => {
        routeSubscriptions([makeActiveSubscription({ currentPeriodEnd: undefined })], []);

        const json = await (await post(subscriptionPOST, body)).json();

        expect(json).toEqual(
            expect.objectContaining({ err: true, message: expect.stringContaining("no billing period end date") }),
        );
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
    });

    it.each([
        ["month", true],
        ["year", false],
    ])("an open checkout billed every %s blocks it: %s", async (interval, blocks) => {
        db.addItemToDb.mockResolvedValue({ _id: SCHEDULED_ID });
        db.getDataFromDb.mockImplementation(
            async ({ category, data }: { category: string; data: { status?: unknown } }) => {
                if (category === "tenants") return [{ _id: TENANT }];
                if (category === "plans") return [cheapPlan];
                if (category !== "subscriptions" || data.status === "scheduled") return [];
                if (data.status === "active") return [makeActiveSubscription()];
                return [{ _id: "64b0000000000000000000f9", price: 200, interval, status: "payment_session_pending" }];
            },
        );

        const json = await (await post(subscriptionPOST, body)).json();

        expect(Boolean(json.err)).toBe(blocks);
    });

    it("inserts one scheduled subscription activating at the period end", async () => {
        routeSubscriptions([makeActiveSubscription()], []);
        db.addItemToDb.mockResolvedValue({ _id: SCHEDULED_ID });

        const json = await (await post(subscriptionPOST, body)).json();

        expect(json.err).toBeFalsy();
        expect(json.data.subscriptionId).toBe(SCHEDULED_ID);
        expect(db.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ id: CURRENT_ID, data: { cancelAt: periodEnd } }),
        );
        expect(db.addItemToDb).toHaveBeenCalledTimes(1);
        expect(db.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ status: "scheduled", scheduledActivationDate: periodEnd }),
            }),
        );
        // A paid target plan is not switched for free: the owner is told to pay for it.
        expect(json.message).toContain("complete payment for Basic");
    });

    it("a concurrent insert losing the unique index reuses the winner's scheduled row", async () => {
        let scheduledReads = 0;
        db.getDataFromDb.mockImplementation(
            async ({ category, data }: { category: string; data: { status?: unknown } }) => {
                if (category === "tenants") return [{ _id: TENANT }];
                if (category === "plans") return [cheapPlan];
                if (category !== "subscriptions") return [];
                if (data.status === "active") return [makeActiveSubscription()];
                if (data.status !== "scheduled") return [];
                // First read: none yet; after the duplicate-key insert: the winner.
                scheduledReads += 1;
                return scheduledReads === 1 ? [] : [{ _id: SCHEDULED_ID, tenantId: SYSTEM_TENANT, status: "scheduled" }];
            },
        );
        db.addItemToDb.mockRejectedValue(Object.assign(new Error("E11000 duplicate key"), { code: 11000 }));
        db.updateItemFromDb.mockResolvedValue({ matchedCount: 1 });

        const json = await (await post(subscriptionPOST, body)).json();

        expect(json.err).toBeFalsy();
        expect(json.data.subscriptionId).toBe(SCHEDULED_ID);
        expect(db.addItemToDb).toHaveBeenCalledTimes(1);
        expect(db.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ id: SCHEDULED_ID, filterValues: { tenantId: SYSTEM_TENANT, status: "scheduled" } }),
        );
    });

    it("rethrows a non-duplicate insert error", async () => {
        routeSubscriptions([makeActiveSubscription()], []);
        db.addItemToDb.mockRejectedValue(new Error("connection lost"));

        const json = await (await post(subscriptionPOST, body)).json();

        expect(json.err).toBe(true);
        expect(db.updateItemFromDb).not.toHaveBeenCalledWith(expect.objectContaining({ id: SCHEDULED_ID }));
        // Nothing was scheduled, so the current plan must not end either
        expect(db.updateItemFromDb).toHaveBeenLastCalledWith(
            expect.objectContaining({ id: CURRENT_ID, data: { cancelAt: null }, filterValues: { tenantId: SYSTEM_TENANT, status: "active", cancelAt: periodEnd } }),
        );
    });

    describe("a downgrade that could not be saved", () => {
        const earlier = new Date("2030-05-20T00:00:00Z");
        const restores = () => db.updateItemFromDb.mock.calls.map(([args]) => args).filter((args) => args.filterValues?.cancelAt);
        /** The scheduled row is read once, then what another request left. */
        const fail = async (current: Record<string, unknown>, before: unknown[], after: unknown[]) => {
            let reads = 0;
            db.getDataFromDb.mockImplementation(async ({ category, data }: { category: string; data: { status?: unknown } }) => {
                if (category === "tenants") return [{ _id: TENANT }];
                if (category === "plans") return [cheapPlan];
                if (category !== "subscriptions") return [];
                if (data.status === "active") return [makeActiveSubscription(current)];
                if (data.status !== "scheduled") return [];
                reads += 1;
                return reads === 1 ? before : after;
            });
            db.addItemToDb.mockRejectedValue(new Error("connection lost"));
            db.updateItemFromDb.mockImplementation(async ({ id }: { id: string }) => ({ matchedCount: id === SCHEDULED_ID ? 0 : 1 }));
            return (await post(subscriptionPOST, body)).json();
        };
        const row = { _id: SCHEDULED_ID, tenantId: SYSTEM_TENANT, status: "scheduled", planName: "Basic" };

        it("keeps the current plan when the scheduled one was cancelled meanwhile", async () => {
            expect((await fail({ cancelAt: periodEnd }, [row], [])).err).toBe(true);
            expect(restores()).toEqual([expect.objectContaining({ id: CURRENT_ID, data: { cancelAt: null } })]);
        });

        it("leaves the end date to another request that did schedule one", async () => {
            expect((await fail({}, [], [row])).err).toBe(true);
            expect(restores()).toEqual([]);
        });

        it("keeps a plan whose renewal is only late", async () => {
            await fail({ currentPeriodEnd: new Date("2020-01-01") }, [], []);
            expect(restores()).toEqual([expect.objectContaining({ id: CURRENT_ID, data: { cancelAt: null } })]);
        });

        it("gives back an end date the plan had of its own", async () => {
            await fail({ cancelAt: earlier }, [], []);
            expect(restores()).toEqual([expect.objectContaining({ data: { cancelAt: earlier } })]);
        });

        it.each([["already cancelled at PayPal", { paypalCancelledAt: earlier }], ["that was ending and is past its period", { currentPeriodEnd: new Date("2020-01-01"), cancelAt: new Date("2020-01-01") }]])(
            "a plan %s still ends", async (_name, current) => {
                await fail(current, [], []);
                expect(restores()).toEqual([]);
            });
    });

    it("refuses when the scheduled row was activated in between (update matched nothing)", async () => {
        routeSubscriptions(
            [makeActiveSubscription()],
            [{ _id: SCHEDULED_ID, tenantId: SYSTEM_TENANT, status: "scheduled", planName: "Basic" }],
        );
        db.updateItemFromDb.mockImplementation(async ({ id }: { id: string }) =>
            id === SCHEDULED_ID ? { matchedCount: 0 } : { matchedCount: 1 },
        );

        const json = await (await post(subscriptionPOST, body)).json();

        expect(json).toEqual(
            expect.objectContaining({ err: true, message: expect.stringContaining("modified or activated in the meantime") }),
        );
        expect(db.addItemToDb).not.toHaveBeenCalled();
    });

    it("a retry reuses the existing scheduled downgrade instead of inserting another", async () => {
        routeSubscriptions(
            [makeActiveSubscription()],
            [{ _id: SCHEDULED_ID, tenantId: SYSTEM_TENANT, status: "scheduled", planName: "Basic" }],
        );

        const json = await (await post(subscriptionPOST, body)).json();

        expect(json.err).toBeFalsy();
        expect(json.data.subscriptionId).toBe(SCHEDULED_ID);
        expect(db.addItemToDb).not.toHaveBeenCalled();
        expect(db.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                id: SCHEDULED_ID,
                data: expect.objectContaining({ planId: PLAN_ID, scheduledActivationDate: periodEnd }),
                filterValues: { tenantId: SYSTEM_TENANT, status: "scheduled" },
            }),
        );
    });
});

// Body characterization (Phase 9): malformed bodies return the same literal,
// with no DB read, write or provider call. Bodies reaching the handler always
// carry an ObjectId `activeTenant._id` (the auth guard's membership lookup
// needs it), so only the read fields vary here.
describe("POST /api/payments/capture body", () => {
    const ORDER_REQUIRED = { err: true, message: "orderId is required" };

    it.each([
        ["an empty object", { orderId: {} }],
        ["an operator object", { orderId: { $gt: "" } }],
        ["an empty string", { orderId: "" }],
        ["a number", { orderId: 5 }],
        ["null", { orderId: null }],
        ["an array", { orderId: ["ORDER-1"] }],
        ["missing", {}],
    ])("orderId %s → the orderId literal, nothing read or captured", async (_label, fields) => {
        const res = await post(capturePOST, { ...fields, activeTenant: { _id: TENANT } });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(ORDER_REQUIRED);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
        expect(provider.capturePayment).not.toHaveBeenCalled();
        expect(payments.processPaymentWebhook).not.toHaveBeenCalled();
    });

    it("a string orderId reaches the tenant-pinned session lookup unchanged", async () => {
        routeDb({ checkoutSessions: [] });

        const res = await post(capturePOST, { orderId: "ORDER-7", activeTenant: { _id: TENANT }, extra: 1 });

        expect(await res.json()).toEqual({ err: true, message: "Checkout session not found or not accessible" });
        expect(db.getDataFromDb).toHaveBeenCalledTimes(1);
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
                data: { providerSessionId: "ORDER-7", tenantId: TENANT },
            }),
        );
    });
});

describe("POST /api/payments/subscription body", () => {
    const IDS_REQUIRED = { err: true, message: "A valid plan and merchant account id are required" };

    it.each([
        ["newPlanId not an ObjectId", { newPlanId: "x" }],
        ["newPlanId an operator object", { newPlanId: { $ne: null } }],
        ["newPlanId missing", {}],
        ["newPlanId a number", { newPlanId: 5 }],
        ["merchantAccountId null", { newPlanId: PLAN_ID, merchantAccountId: null }],
        ["merchantAccountId an operator object", { newPlanId: PLAN_ID, merchantAccountId: { $ne: null } }],
        ["merchantAccountId not an ObjectId", { newPlanId: PLAN_ID, merchantAccountId: "zz" }],
        ["merchantAccountId empty", { newPlanId: PLAN_ID, merchantAccountId: "" }],
    ])("%s → the ids literal, nothing read or written", async (_label, fields) => {
        const res = await post(subscriptionPOST, { ...fields, activeTenant: { _id: TENANT } });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(IDS_REQUIRED);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(provider.createSubscriptionPlan).not.toHaveBeenCalled();
        expect(provider.createSubscription).not.toHaveBeenCalled();
    });

    it("an omitted merchantAccountId passes the id check (downgrades never charge)", async () => {
        routeDb({ tenants: [] });

        const res = await post(subscriptionPOST, { newPlanId: PLAN_ID, activeTenant: { _id: TENANT } });

        expect(await res.json()).toEqual({
            err: true,
            message: "Tenant not found or you don't have access to it",
        });
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "tenants", data: { _id: TENANT } }),
        );
    });

    it("the server tenant wins over body.activeTenant._id", async () => {
        routeDb({ tenants: [] });

        await post(subscriptionPOST, {
            newPlanId: PLAN_ID,
            merchantAccountId: MA_ID,
            activeTenant: { _id: "64b0000000000000000000ff" },
        });

        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "tenants", data: { _id: TENANT } }),
        );
    });

    // Not reachable through the auth middleware (it always sets ctx.tenantId):
    // pins that the body.activeTenant._id fallback is kept.
    it("falls back to body.activeTenant._id when ctx.tenantId is unset", async () => {
        routeDb({ tenants: [] });
        const body = { newPlanId: PLAN_ID, merchantAccountId: MA_ID, activeTenant: { _id: TENANT } };
        ctx.current = { body, userToken: { name: "U", email: "u@example.com" } };

        await subscriptionPOST(
            new Request("http://localhost/api/payments/x", { method: "POST", body: JSON.stringify(body) }),
        );

        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "tenants", data: { _id: TENANT } }),
        );
    });

    it("an unresolved system tenant fails before the body check", async () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");

        const res = await post(subscriptionPOST, { newPlanId: "x", activeTenant: { _id: TENANT } });
        const json = await res.json();

        expect(json.err).toBe(true);
        expect(res.status).toBe(500);
        expect(json.message).toBe("An error occurred, please try again later");
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });
});

// Payment unique indexes unavailable: no provider call may charge the buyer,
// since the charge could not be recorded idempotently.
describe("payment routes refuse before any charge while the payment indexes are unavailable", () => {
    const refuseIndexes = async () => {
        const { PaymentIndexesUnavailableError } = await import("@moix197/payments/src/helpers/paymentIndexGate");
        payments.ensurePaymentIndexes.mockRejectedValueOnce(new PaymentIndexesUnavailableError(new Error("E11000")));
    };

    it("capture: 503 and capturePayment is NOT called", async () => {
        await refuseIndexes();
        routeDb({
            checkoutSessions: [{ _id: "s1", provider: "paypal", targetId: INVOICE_ID, merchantAccountId: MA_ID }],
            invoices: [makeInvoice()],
            merchantAccounts: [merchantAccount],
        });

        const res = await post(capturePOST, { orderId: "ORDER-1" });

        expect(res.status).toBe(503);
        expect(provider.capturePayment).not.toHaveBeenCalled();
        expect(payments.processPaymentWebhook).not.toHaveBeenCalled();
    });

    it("checkout: 503 before any write and createOneTimePayment is NOT called", async () => {
        await refuseIndexes();
        routeDb({
            plans: [{ _id: PLAN_ID, name: "Pack", price: 10, totalPrice: 10, currency: "USD", interval: "once" }],
            merchantAccounts: [merchantAccount],
        });

        const res = await post(checkoutPOST, { planId: PLAN_ID, merchantAccountId: MA_ID, invoiceId: INVOICE_ID });

        expect(res.status).toBe(503);
        expect(provider.createOneTimePayment).not.toHaveBeenCalled();
        expect(payments.findOrCreatePaymentContact).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
    });

    it("subscription: 503 before any write and no provider plan/subscription is created", async () => {
        await refuseIndexes();
        routeDb({
            tenants: [{ _id: TENANT }],
            plans: [{ _id: PLAN_ID, name: "Pro", price: 10, currency: "USD", interval: "month" }],
            merchantAccounts: [merchantAccount],
        });

        const res = await post(subscriptionPOST, { newPlanId: PLAN_ID, merchantAccountId: MA_ID, activeTenant: { _id: TENANT } });

        expect(res.status).toBe(503);
        expect(provider.createSubscriptionPlan).not.toHaveBeenCalled();
        expect(provider.createSubscription).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
    });
});
