/**
 * Regression: the provider-cancel marker was written as `providerCancelledAt`,
 * which is not a Subscription schema field (silently dropped), and the 48h
 * pre-expiry job never wrote any marker, so `paypalCancelledAt` (what the
 * pending-cancellation query filters on) stayed null and every run cancelled
 * the same provider subscription again.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { cancelProviderSubscription, type SubscriptionCancelProvider } from "../helpers/subscription";
import { cancelPayPalSubscriptionsBeforeExpiry } from "../helpers/subscriptionLifecycle";
import type { DbReadQuery, UpdateItemFromDb } from "../documents";
import { mockGetDataFromDb } from "./fakeDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));
vi.mock("@moix197/server-helpers", () => ({
    resolveRecipients: vi.fn().mockResolvedValue([]),
    getUserDisplay: vi.fn().mockResolvedValue({ name: "T", email: "t@t.com" }),
}));

const SYSTEM = "64b000000000000000000009";
const SUB_ID = "64b0000000000000000000b1";
const PERIOD_END = new Date("2027-01-01T00:00:00Z");

function makeSubscription(overrides: Record<string, unknown> = {}) {
    return {
        _id: SUB_ID,
        tenantId: SYSTEM,
        parentModel: "Tenant",
        parent_id: "64b0000000000000000000aa",
        status: "active",
        cancelAt: PERIOD_END,
        paypalCancelledAt: null,
        currentPeriodEnd: PERIOD_END,
        ...overrides,
    };
}

function rowsByCategory(subscription: Record<string, unknown>) {
    return mockGetDataFromDb(async ({ category }: DbReadQuery) => {
        if (category === "subscriptions") return [subscription];
        if (category === "checkoutSessions") {
            return [{ _id: "cs1", tenantId: SYSTEM, provider: "paypal", providerSessionId: "I-SUB", merchantAccountId: "ma1" }];
        }
        if (category === "merchantAccounts") return [{ _id: "ma1", tenantId: SYSTEM, provider: "paypal" }];
        return [];
    });
}

function makeProvider(cancel: SubscriptionCancelProvider["cancelSubscription"]): SubscriptionCancelProvider {
    return { cancelSubscription: cancel, getSubscriptionDetails: vi.fn() };
}

function writtenFields(update: ReturnType<typeof vi.fn<UpdateItemFromDb>>) {
    return update.mock.calls.filter(([q]) => q.category === "subscriptions").map(([q]) => q.data);
}

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cancelProviderSubscription marker", () => {
    it("writes paypalCancelledAt (a schema field), never providerCancelledAt", async () => {
        const updateItemFromDb = vi.fn<UpdateItemFromDb>().mockResolvedValue({ matchedCount: 1 });

        const result = await cancelProviderSubscription(
            { subscriptionId: SUB_ID, systemTenantId: SYSTEM, updateCancelAt: true, models: {} },
            {
                getDataFromDb: rowsByCategory(makeSubscription()),
                updateItemFromDb,
                initializePaymentProvider: () => makeProvider(vi.fn().mockResolvedValue(undefined)),
            }
        );

        expect(result.success).toBe(true);
        const [fields] = writtenFields(updateItemFromDb);
        expect(fields).toEqual({ cancelAt: PERIOD_END, paypalCancelledAt: expect.any(Date) });
        expect(fields).not.toHaveProperty("providerCancelledAt");
    });
});

describe("cancelPayPalSubscriptionsBeforeExpiry marker", () => {
    function deps(cancel: SubscriptionCancelProvider["cancelSubscription"]) {
        return {
            getDataFromDb: rowsByCategory(makeSubscription()),
            updateItemFromDb: vi.fn<UpdateItemFromDb>().mockResolvedValue({ matchedCount: 1 }),
            initializePaymentProvider: vi.fn(() => makeProvider(cancel)),
            secureBroadcast: vi.fn(),
            sendEmails: vi.fn(),
            models: {},
            systemTenantId: SYSTEM,
        };
    }

    it("marks the subscription paypalCancelledAt after the provider cancel succeeds", async () => {
        const d = deps(vi.fn().mockResolvedValue(undefined));

        const result = await cancelPayPalSubscriptionsBeforeExpiry(d);

        expect(result.processed).toBe(1);
        expect(d.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: SUB_ID,
                data: { paypalCancelledAt: expect.any(Date) },
                filterValues: { tenantId: SYSTEM },
            })
        );
    });

    it("does not mark the subscription when the provider cancel fails", async () => {
        const d = deps(vi.fn().mockRejectedValue(new Error("PayPal 500")));
        d.initializePaymentProvider.mockReturnValue({
            cancelSubscription: vi.fn().mockRejectedValue(new Error("PayPal 500")),
            getSubscriptionDetails: vi.fn().mockRejectedValue(new Error("PayPal 500")),
        });

        const result = await cancelPayPalSubscriptionsBeforeExpiry(d);

        expect(result.failed).toBe(1);
        expect(JSON.stringify(writtenFields(d.updateItemFromDb))).not.toContain("paypalCancelledAt");
        // Flagged, so the retry job picks it up once the row has ended.
        expect(d.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: {
                    $set: { "meta.pendingProviderCancel": expect.objectContaining({ attempts: 1, lastError: "PayPal 500" }) },
                },
            }),
        );
    });
});
