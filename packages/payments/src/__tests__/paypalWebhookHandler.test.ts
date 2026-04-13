import { describe, it, expect, vi, beforeEach } from "vitest";
import { loadPaypalFixture } from "@moix197/payments/testing";
import { makeDbMocks, resetDbMocks, type DbMocks } from "@moix197/test-utils/mocks";
import {
    processPaypalWebhookEvent,
    type PayPalWebhookEvent,
    type PaypalWebhookHandlerResponse,
    type PaypalWebhookHandlerDeps,
} from "../helpers/paypalWebhookHandler";

// ==================== TEST CONSTANTS ====================

const SYSTEM_TENANT_ID = "system-tenant-000";
const MODELS = {}; // handler passes models through to DB functions; the mocks ignore it

// ==================== TEST HELPER ====================

/**
 * Options to configure mock DB responses for a specific fixture run.
 * Each key maps to the resolved value for sequential `getDataFromDb` calls.
 * The handler often makes multiple get calls (subscriptions, checkoutSessions,
 * old subscriptions, invoices, etc.) — use `getSequence` to control each one.
 */
interface RunWebhookHandlerOptions {
    /** Sequential resolved values for getDataFromDb. Each entry is one call. */
    getSequence?: unknown[];
    /** Default resolved value for addItemToDb. */
    addReturn?: unknown;
    /** Default resolved value for updateItemFromDb. */
    updateReturn?: unknown;
    /** Override the mapPaymentStatus function. */
    mapPaymentStatus?: (status: string) => any;
}

interface RunWebhookHandlerResult {
    response: PaypalWebhookHandlerResponse;
    mocks: DbMocks;
    secureBroadcast: ReturnType<typeof vi.fn>;
}

/**
 * Load a PayPal fixture and run it through processPaypalWebhookEvent
 * with fully mocked DB deps. Returns the handler response and all
 * mock instances for assertion.
 */
async function runWebhookHandler(
    fixtureName: string,
    options: RunWebhookHandlerOptions = {},
): Promise<RunWebhookHandlerResult> {
    const event = loadPaypalFixture(fixtureName) as PayPalWebhookEvent;
    const mocks = makeDbMocks();

    // Wire up sequential getDataFromDb responses
    if (options.getSequence) {
        for (const value of options.getSequence) {
            mocks.getDataFromDb.mockResolvedValueOnce(value as never);
        }
    }

    if (options.addReturn !== undefined) {
        mocks.addItemToDb.mockResolvedValue(options.addReturn as never);
    }

    if (options.updateReturn !== undefined) {
        mocks.updateItemFromDb.mockResolvedValue(options.updateReturn as never);
    }

    const secureBroadcast = vi.fn();

    const mapPaymentStatus = options.mapPaymentStatus ?? ((status: string) => {
        switch (status.toUpperCase()) {
            case "COMPLETED":
            case "APPROVED":
                return "paid";
            case "DECLINED":
            case "FAILED":
                return "failed";
            case "REFUNDED":
                return "refunded";
            case "VOIDED":
                return "void";
            default:
                return "pending";
        }
    });

    const deps: PaypalWebhookHandlerDeps = {
        getDataFromDb: mocks.getDataFromDb,
        addItemToDb: mocks.addItemToDb,
        updateItemFromDb: mocks.updateItemFromDb,
        secureBroadcast,
        mapPaymentStatus,
    };

    const response = await processPaypalWebhookEvent(
        {
            event,
            systemTenantId: SYSTEM_TENANT_ID,
            models: MODELS,
        },
        deps,
    );

    return { response, mocks, secureBroadcast };
}

// ==================== SMOKE TEST ====================

describe("runWebhookHandler harness", () => {
    it("runs a fixture without hitting real DB or PayPal", async () => {
        // Use a subscription fixture — simplest path with predictable mock needs.
        // BILLING.SUBSCRIPTION.SUSPENDED calls updateSubscriptionFromWebhook
        // which needs: getDataFromDb (subscriptions) → getDataFromDb (checkoutSessions)
        const mockSubscription = {
            _id: "sub-001",
            parent_id: "tenant-001",
            status: "active",
        };
        const mockCheckoutSession = {
            _id: "cs-001",
            providerSessionId: "I-PE7JWXKGVN0R", // matches the fixture resource.id
        };

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "billing-subscription-suspended",
            {
                getSequence: [
                    // 1st get: subscriptions for tenant
                    [mockSubscription],
                    // 2nd get: checkoutSessions matching providerSessionId
                    [mockCheckoutSession],
                ],
            },
        );

        // Handler should have processed successfully
        expect(response.status).toBe("processed");
        expect(response.message).toBe("Subscription suspended");

        // Should have called updateItemFromDb (to update subscription status)
        expect(mocks.updateItemFromDb).toHaveBeenCalled();

        // Should have broadcast the suspension
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "category:itemUpdated",
                category: "subscriptions",
            }),
        );

        // Should NOT have hit addItemToDb (suspension doesn't create records)
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });

    it("returns 'ignored' for unhandled event types", async () => {
        // billing-subscription-created is captured but not handled by the route
        const { response, mocks } = await runWebhookHandler(
            "billing-subscription-created",
        );

        expect(response.status).toBe("ignored");
        expect(response.message).toContain("not processed");

        // No DB calls should have been made
        expect(mocks.getDataFromDb).not.toHaveBeenCalled();
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
        expect(mocks.updateItemFromDb).not.toHaveBeenCalled();
    });
});

export { runWebhookHandler, SYSTEM_TENANT_ID, MODELS };
export type { RunWebhookHandlerOptions, RunWebhookHandlerResult };
