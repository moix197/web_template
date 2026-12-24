/**
 * Path 4: a subscription activated by the `activate-paid` fallback kept a
 * `pending` checkout session, and `cancelProviderSubscription` only looked at
 * `approved` ones, so its provider subscription was never cancelled.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { cancelProviderSubscription } from "../helpers/subscription";
import { findProviderSubscriptionSession } from "../helpers/providerSubscriptionRef";
import { activatePaidSubscriptions } from "../helpers/subscriptionLifecycle";
import { createMemoryDb, type MemoryTables, type Row } from "./memoryDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const SUB = "0000000000000000000000b1";
const MERCHANT = "0000000000000000000000d0";

function makeSession(overrides: Row = {}): Row {
    return {
        _id: "0000000000000000000000c0", tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: SUB,
        provider: "paypal", merchantAccountId: MERCHANT, providerSessionId: "I-SUB", status: "pending",
        createdAt: new Date("2026-11-01T00:00:00Z"), ...overrides,
    };
}

function makeSub(overrides: Row = {}): Row {
    return {
        _id: SUB, tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT, billingAccountCustomerId: TENANT,
        planId: "0000000000000000000000e1", price: 10, currency: "USD", interval: "month", intervalCount: 1,
        status: "active", currentPeriodEnd: new Date("2027-01-01T00:00:00Z"), meta: {}, ...overrides,
    };
}

function setup(tables: MemoryTables) {
    const db = createMemoryDb({ merchantAccounts: [{ _id: MERCHANT, tenantId: SYSTEM, provider: "paypal" }], ...tables });
    const provider = { cancelSubscription: vi.fn().mockResolvedValue(undefined), getSubscriptionDetails: vi.fn() };
    const deps = {
        getDataFromDb: db.getDataFromDb,
        updateItemFromDb: db.updateItemFromDb,
        addItemToDb: db.addItemToDb,
        initializePaymentProvider: vi.fn().mockReturnValue(provider),
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        sendEmails: vi.fn(),
        models: {},
        systemTenantId: SYSTEM,
    };
    return { db, deps, provider };
}

const cancel = (deps: ReturnType<typeof setup>["deps"]) =>
    cancelProviderSubscription({ subscriptionId: SUB, systemTenantId: SYSTEM, updateCancelAt: false, models: {} }, deps);

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("cancelProviderSubscription session lookup", () => {
    it("cancels the provider subscription of an active row whose session is still pending", async () => {
        const { deps, provider } = setup({ subscriptions: [makeSub()], checkoutSessions: [makeSession()] });
        const result = await cancel(deps);
        expect(result).toEqual(expect.objectContaining({ success: true, code: "cancelled" }));
        expect(provider.cancelSubscription).toHaveBeenCalledWith("I-SUB", expect.any(String));
    });

    it("prefers the approved session, else the newest; ignores one-time sessions", async () => {
        const { deps } = setup({
            checkoutSessions: [
                makeSession({ _id: "0000000000000000000000c1", providerSessionId: "I-OLD", status: "expired", createdAt: new Date("2026-10-01T00:00:00Z") }),
                makeSession({ _id: "0000000000000000000000c2", providerSessionId: "I-NEW", createdAt: new Date("2026-11-02T00:00:00Z") }),
                makeSession({ _id: "0000000000000000000000c3", kind: "one_time", providerSessionId: "ORDER-1", createdAt: new Date("2026-12-01T00:00:00Z") }),
            ],
        });
        expect((await findProviderSubscriptionSession(SUB, SYSTEM, deps.getDataFromDb, {}))?.providerSessionId).toBe("I-NEW");

        await deps.updateItemFromDb({ category: "checkoutSessions", id: "0000000000000000000000c1", data: { status: "approved" }, models: {} });
        expect((await findProviderSubscriptionSession(SUB, SYSTEM, deps.getDataFromDb, {}))?.providerSessionId).toBe("I-OLD");
    });

    it("a paid row without any provider id is a failure, never a silent success", async () => {
        const { deps, provider } = setup({ subscriptions: [makeSub()], checkoutSessions: [makeSession({ providerSessionId: null })] });
        expect(await cancel(deps)).toMatchObject({ success: false, code: "provider_id_missing" });
        expect(provider.cancelSubscription).not.toHaveBeenCalled();
    });

    it.each([
        ["a free plan", { price: 0 }],
        ["a trial", { meta: { trial: { isTrial: true } } }],
        ["a scheduled plan", { status: "scheduled" }],
        ["a scheduled plan that awaits its checkout", { status: "payment_session_pending", meta: { awaitingCheckout: { reason: "scheduled_downgrade" } } }],
    ])("%s never had one: nothing to cancel", async (_label, overrides) => {
        const { deps } = setup({ subscriptions: [makeSub(overrides)] });
        expect((await cancel(deps)).code).toBe("no_provider_subscription");
    });

    it("a comp is no proof that there is nothing to cancel", async () => {
        const { deps } = setup({ subscriptions: [makeSub({ meta: { compedBy: { until: new Date("2027-01-01T00:00:00Z") } } })] });
        expect((await cancel(deps)).code).toBe("provider_id_missing");
    });

    it("uses the stored id, not another one in a leftover session", async () => {
        const stored = { provider: "paypal", id: "I-STORED", merchantAccountId: MERCHANT };
        const { deps, provider } = setup({ subscriptions: [makeSub({ providerSubscription: stored })], checkoutSessions: [makeSession()] });
        expect((await cancel(deps)).code).toBe("cancelled");
        expect(provider.cancelSubscription).toHaveBeenCalledWith("I-STORED", expect.any(String));
    });

    it("an id recovered without its merchant account fails visibly", async () => {
        const { deps } = setup({ subscriptions: [makeSub({ providerSubscription: { provider: "paypal", id: "I-1", merchantAccountId: null } })] });
        expect(await cancel(deps)).toMatchObject({ success: false, code: "merchant_account_not_found" });
    });
});

describe("activate-paid fallback", () => {
    it("marks the pending checkout session approved when it activates", async () => {
        const invoice = {
            _id: "0000000000000000000000f1", tenantId: SYSTEM, kind: "recurring", subscriptionId: SUB, parentModel: "Subscription", parent_id: SUB,
            payerCustomerId: TENANT, amountDue: 10, currency: "USD", provider: "paypal", status: "paid", transactions: ["0000000000000000000000f2"],
        };
        const tx = { _id: "0000000000000000000000f2", tenantId: SYSTEM, invoiceId: invoice._id, transactionId: "SALE-1", provider: "paypal", amount: 10, currency: "USD", status: "paid" };
        const { db, deps } = setup({
            subscriptions: [makeSub({ status: "pending_activation" })],
            checkoutSessions: [makeSession()],
            tenants: [{ _id: TENANT, status: "active" }],
            invoices: [invoice],
            transactions: [tx],
        });

        await activatePaidSubscriptions(deps);

        expect(db.find("subscriptions", SUB)!.status).toBe("active");
        expect(db.find("checkoutSessions", "0000000000000000000000c0")!.status).toBe("approved");
    });

    it("leaves the session alone when there is no verified payment", async () => {
        const { db, deps } = setup({ subscriptions: [makeSub({ status: "pending_activation" })], checkoutSessions: [makeSession()] });
        await activatePaidSubscriptions(deps);
        expect(db.find("checkoutSessions", "0000000000000000000000c0")!.status).toBe("pending");
    });
});
