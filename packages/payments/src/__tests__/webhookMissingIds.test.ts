/**
 * A provider event without its subscription id or charge id must be refused
 * before any write: Mongo matches a missing value against rows whose field is
 * null, and an invoice inserted before the transaction fails is left orphaned.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRecurringInvoiceAndTransaction, updateSubscriptionFromWebhook } from "../helpers/webhook";
import type { SubscriptionDoc } from "../documents";
import { createMemoryDb, type Row } from "./memoryDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const SUB = "0000000000000000000000b0";

function makeSub(overrides: Row = {}): Row {
    return {
        _id: SUB, tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT, billingAccountCustomerId: TENANT,
        planId: "0000000000000000000000e1", planName: "Basic", price: 10, currency: "USD", interval: "month", intervalCount: 1,
        billToDisplay: { name: "Owner", email: "o@acme.test" }, status: "active",
        ...overrides,
    };
}

function setup() {
    return createMemoryDb({
        subscriptions: [makeSub()],
        // providerSessionId defaults to null until the provider answers.
        checkoutSessions: [{ _id: "0000000000000000000000c0", tenantId: SYSTEM, targetModel: "Subscription", targetId: SUB, provider: "paypal", providerSessionId: null, status: "pending" }],
        invoices: [],
        transactions: [],
    });
}

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("updateSubscriptionFromWebhook", () => {
    it.each([undefined, ""])("refuses an event whose subscription id is %j", async (providerSubscriptionId) => {
        const db = setup();

        await expect(
            updateSubscriptionFromWebhook(
                { providerSubscriptionId, subscriptionData: { status: "cancelled" }, updateCheckoutSession: true, tenantId: SYSTEM, models: {} },
                db,
            ),
        ).rejects.toThrow("Subscription not found");

        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(db.find("subscriptions", SUB)!.status).toBe("active");
    });
});

describe("createRecurringInvoiceAndTransaction", () => {
    it("refuses a charge without an id before writing an invoice", async () => {
        const db = setup();
        const subscription = db.find("subscriptions", SUB)! as unknown as SubscriptionDoc;

        await expect(
            createRecurringInvoiceAndTransaction(
                { subscription, saleId: undefined, amount: 10, currency: "USD", tenantId: SYSTEM, provider: "paypal", meta: {}, models: {} },
                db,
            ),
        ).rejects.toThrow("no charge id");

        expect(db.addItemToDb).not.toHaveBeenCalled();
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
    });
});
