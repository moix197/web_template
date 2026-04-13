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

    // NOTE: The real PayPalProvider.mapPaymentStatus is missing "DENIED"
    // in its switch — it falls through to "pending" instead of "failed".
    // This test helper maps it correctly. The provider needs a one-line fix
    // to add "DENIED" alongside "DECLINED"/"FAILED".
    const mapPaymentStatus = options.mapPaymentStatus ?? ((status: string) => {
        switch (status.toUpperCase()) {
            case "COMPLETED":
            case "APPROVED":
                return "paid";
            case "DENIED":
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

// ==================== PHASE 3: CAPTURE FLOW TESTS ====================

// Shared mock factories for capture tests
function makeMockInvoice(overrides: Record<string, any> = {}) {
    return {
        _id: "inv-001",
        tenantId: "aaa111222333444555666001",
        status: "pending",
        transactions: [],
        payerCustomerId: "cust-001",
        billToEmail: "buyer@example.com",
        ...overrides,
    };
}

function makeMockTransaction(overrides: Record<string, any> = {}) {
    return {
        _id: "txn-001",
        tenantId: "aaa111222333444555666001",
        transactionId: "42311647XV020574X",
        status: "paid",
        invoiceId: "inv-001",
        ...overrides,
    };
}

function makeMockCheckoutSession(overrides: Record<string, any> = {}) {
    return {
        _id: "cs-cap-001",
        tenantId: "aaa111222333444555666001",
        targetModel: "Invoice",
        targetId: "inv-001",
        status: "pending",
        ...overrides,
    };
}

describe("PAYMENT.CAPTURE.COMPLETED", () => {
    // DB call sequence for a successful capture:
    // 1. getDataFromDb invoices (handler — fetch invoice for payer info)
    // 2. getDataFromDb invoices (processPaymentWebhook — validate invoice exists)
    // 3. getDataFromDb transactions (idempotency check — no existing)
    // 4. getDataFromDb checkoutSessions (status is "paid" → find pending sessions)
    //
    // Writes:
    // 1. addItemToDb transaction
    // 2. updateItemFromDb invoice (status + transactions array)
    // 3. updateItemFromDb checkoutSession (status → "approved")

    const mockInvoice = makeMockInvoice();
    const mockTransaction = makeMockTransaction();
    const mockCheckoutSession = makeMockCheckoutSession();

    it("creates transaction and updates invoice to paid", async () => {
        const { response, mocks } = await runWebhookHandler(
            "payment-capture-completed",
            {
                getSequence: [
                    [mockInvoice],          // 1. handler: fetch invoice
                    [mockInvoice],          // 2. processPaymentWebhook: validate invoice
                    [],                     // 3. no existing transaction
                    [mockCheckoutSession],  // 4. pending checkout sessions
                ],
                addReturn: mockTransaction,
            },
        );

        expect(response.status).toBe("processed");
        expect(response.invoiceStatus).toBe("paid");

        // Transaction was created (not updated)
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                data: expect.objectContaining({
                    status: "paid",
                    transactionId: "42311647XV020574X",
                    amount: 57,
                    currency: "USD",
                    provider: "paypal",
                }),
            }),
        );

        // Invoice updated with paid status
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                data: expect.objectContaining({
                    status: "paid",
                }),
            }),
        );

        // CheckoutSession updated to approved
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
                data: expect.objectContaining({
                    status: "approved",
                }),
            }),
        );
    });

    it("is idempotent — replay updates existing transaction instead of creating", async () => {
        // On replay, the idempotency check finds the existing transaction
        const { response, mocks } = await runWebhookHandler(
            "payment-capture-completed",
            {
                getSequence: [
                    [mockInvoice],              // 1. handler: fetch invoice
                    [mockInvoice],              // 2. processPaymentWebhook: validate invoice
                    [mockTransaction],          // 3. existing transaction found
                    [mockCheckoutSession],      // 4. pending checkout sessions
                ],
            },
        );

        expect(response.status).toBe("processed");

        // Should NOT have created a new transaction
        expect(mocks.addItemToDb).not.toHaveBeenCalled();

        // Should have updated the existing transaction
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn-001",
            }),
        );
    });

    it("returns error when invoice not found", async () => {
        const { response, mocks } = await runWebhookHandler(
            "payment-capture-completed",
            {
                getSequence: [
                    [],  // no invoice found
                ],
            },
        );

        expect(response.status).toBe("error");
        expect(response.message).toBe("Invoice not found");
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });
});

describe("PAYMENT.CAPTURE.DENIED", () => {
    // DB call sequence for a denied capture:
    // 1. getDataFromDb invoices (handler)
    // 2. getDataFromDb invoices (processPaymentWebhook)
    // 3. getDataFromDb transactions (idempotency check)
    // 4. getDataFromDb transactions (determineInvoiceStatus — check for other paid/pending)
    //
    // Writes:
    // 1. addItemToDb transaction (with "failed" status)
    // 2. updateItemFromDb invoice (status → "void" if no other paid/pending transactions)

    const mockInvoice = makeMockInvoice();
    const mockDeniedTransaction = makeMockTransaction({
        _id: "txn-denied-001",
        transactionId: "1YH34677BD7819356",
        status: "failed",
    });

    it("creates failed transaction and voids invoice when no other transactions exist", async () => {
        const { response, mocks } = await runWebhookHandler(
            "payment-capture-denied",
            {
                getSequence: [
                    [mockInvoice],  // 1. handler: fetch invoice
                    [mockInvoice],  // 2. processPaymentWebhook: validate invoice
                    [],             // 3. no existing transaction
                    [],             // 4. no other paid/pending transactions → void
                ],
                addReturn: mockDeniedTransaction,
            },
        );

        expect(response.status).toBe("processed");
        expect(response.invoiceStatus).toBe("void");

        // Transaction created with failed status
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                data: expect.objectContaining({
                    status: "failed",
                    transactionId: "1YH34677BD7819356",
                    amount: 0.5,
                    currency: "EUR",
                }),
            }),
        );

        // Invoice voided
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                data: expect.objectContaining({
                    status: "void",
                }),
            }),
        );

        // No checkoutSession update (only happens on "paid")
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
            }),
        );
    });

    it("keeps invoice pending when other paid/pending transactions exist", async () => {
        const existingPaidTransaction = makeMockTransaction({
            _id: "txn-existing-paid",
            status: "paid",
        });

        const { response } = await runWebhookHandler(
            "payment-capture-denied",
            {
                getSequence: [
                    [mockInvoice],                  // 1. handler
                    [mockInvoice],                  // 2. processPaymentWebhook
                    [],                             // 3. no existing for this capture
                    [existingPaidTransaction],      // 4. another paid transaction exists → pending
                ],
                addReturn: mockDeniedTransaction,
            },
        );

        expect(response.status).toBe("processed");
        expect(response.invoiceStatus).toBe("pending");
    });

    it("is idempotent — replay updates existing transaction instead of creating", async () => {
        const { response, mocks } = await runWebhookHandler(
            "payment-capture-denied",
            {
                getSequence: [
                    [mockInvoice],              // 1. handler
                    [mockInvoice],              // 2. processPaymentWebhook
                    [mockDeniedTransaction],    // 3. existing transaction found
                    [],                         // 4. determineInvoiceStatus
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn-denied-001",
            }),
        );
    });
});

export { runWebhookHandler, SYSTEM_TENANT_ID, MODELS };
export type { RunWebhookHandlerOptions, RunWebhookHandlerResult };
