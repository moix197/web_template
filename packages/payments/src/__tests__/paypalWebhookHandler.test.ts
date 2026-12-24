import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { loadPaypalFixture } from "@moix197/payments/testing";
import { makeDbMocks, resetDbMocks, type DbMocks } from "@moix197/test-utils/mocks";
import {
    processPaypalWebhookEvent,
    type PayPalWebhookEvent,
    type PaypalWebhookHandlerResponse,
    type PaypalWebhookHandlerDeps,
} from "../helpers/paypalWebhookHandler";
import type { WebhookAuthority } from "../helpers/webhookAuthority";

import type { CheckoutSessionDoc, InvoiceDoc, SubscriptionDoc, TenantDoc, TransactionDoc } from "../documents";
import { businessCalls, categoryOf, withoutStoredProviderIds, type FixtureOverrides } from "./fakeDb";
import type { PaymentStatus } from "@moix197/helpers";

// ==================== TEST CONSTANTS ====================

const SYSTEM_TENANT_ID = "system-tenant-000";
const MODELS = {}; // handler passes models through to DB functions; the mocks ignore it

/**
 * The fixtures' customer tenants share the platform PayPal app (the only
 * case where a tenant's PayPal event verifies against PAYPAL_WEBHOOK_ID),
 * so the verified events may touch them. Authority itself: webhookAuthority tests.
 */
const FIXTURE_TENANTS = [
    SYSTEM_TENANT_ID,
    "aaa111222333444555666001",
    "aaa111222333444555666002",
    "697c1e5fd8397dab11aac602",
];
const fixtureAuthority: WebhookAuthority = {
    provider: "paypal",
    merchantAccountId: "ma-system-paypal",
    ownerTenantId: SYSTEM_TENANT_ID,
    canAffectTenant: async (tenantId) => FIXTURE_TENANTS.includes(tenantId),
};

/** Freeze `Date` at the fixture's signed create_time: a miss is still inside its retry window. */
function freezeAtFixtureTime(fixtureName: string): void {
    const { create_time } = loadPaypalFixture(fixtureName) as { create_time: string };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(create_time));
}

/**
 * Return only the addItemToDb / updateItemFromDb calls whose category is NOT
 * "webhookEvents". The Phase 1.1 dedup record is a cross-cutting concern —
 * tests that assert "no DB writes happened" care about business writes, not
 * the dedup insert.
 */
const businessAddCalls = businessCalls;
const businessUpdateCalls = businessCalls;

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
    /** Default resolved value for addItemToDb (all calls return same value). */
    addReturn?: unknown;
    /** Sequential resolved values for addItemToDb. Each entry is one call. */
    addSequence?: unknown[];
    /** Default resolved value for updateItemFromDb. */
    updateReturn?: unknown;
    /** Override the mapPaymentStatus function. */
    mapPaymentStatus?: (status: string) => PaymentStatus;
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

    // Auto-handle the Phase 1.1 WebhookEvent dedup insert. The handler
    // inserts a record keyed by providerEventId at entry; every test needs
    // this to return a stub doc with `_id`. Route non-webhookEvents adds
    // through the test-supplied sequence / default / falling back to undefined.
    const addSequenceQueue: unknown[] = options.addSequence
        ? [...options.addSequence]
        : [];
    mocks.addItemToDb.mockImplementation(async (args: unknown) => {
        if (categoryOf(args) === "webhookEvents") {
            return { _id: "wh-evt-stub" } as never;
        }
        if (addSequenceQueue.length > 0) {
            return addSequenceQueue.shift() as never;
        }
        if (options.addReturn !== undefined) {
            return options.addReturn as never;
        }
        return undefined as never;
    });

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
        getDataFromDb: withoutStoredProviderIds(mocks.getDataFromDb),
        addItemToDb: mocks.addItemToDb,
        updateItemFromDb: mocks.updateItemFromDb,
        secureBroadcast,
        mapPaymentStatus,
        authority: fixtureAuthority,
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
                    // 1st get (Phase 3 fast path): checkoutSessions by providerSessionId
                    [mockCheckoutSession],
                    // 2nd get: subscription by _id
                    [mockSubscription],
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
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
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
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
    });
});

// ==================== PHASE 3: CAPTURE FLOW TESTS ====================

// Shared mock factories for capture tests
function makeMockInvoice(overrides: FixtureOverrides<InvoiceDoc> = {}) {
    return {
        _id: "inv-001",
        tenantId: "aaa111222333444555666001",
        status: "pending",
        transactions: [],
        payerCustomerId: "cust-001",
        billToEmail: "buyer@example.com",
        amountDue: 57,
        currency: "USD",
        ...overrides,
    };
}

function makeMockTransaction(overrides: FixtureOverrides<TransactionDoc> = {}) {
    return {
        _id: "txn-001",
        tenantId: "aaa111222333444555666001",
        transactionId: "42311647XV020574X",
        status: "paid",
        invoiceId: "inv-001",
        ...overrides,
    };
}

function makeMockCheckoutSession(overrides: FixtureOverrides<CheckoutSessionDoc> = {}) {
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
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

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
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);

        // Should have updated the existing transaction
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn-001",
            }),
        );
    });

    it("throws (provider retries) when the invoice is not found yet", async () => {
        freezeAtFixtureTime("payment-capture-completed");
        await expect(
            runWebhookHandler("payment-capture-completed", {
                getSequence: [
                    [],  // no invoice found
                ],
            }),
        ).rejects.toThrow("Invoice not found");
        vi.useRealTimers();
    });
});

describe("PAYMENT.CAPTURE.DENIED", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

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
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn-denied-001",
            }),
        );
    });
});

// ==================== PHASE 4: SUBSCRIPTION LIFECYCLE TESTS ====================

// Shared mock factories for subscription tests

function makeMockSubscription(overrides: FixtureOverrides<SubscriptionDoc> = {}) {
    return {
        _id: "sub-001",
        parent_id: "tenant-001",
        status: "payment_session_pending",
        planId: "plan-paid-001",
        price: 250,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        billingAccountCustomerId: "cust-001",
        billToDisplay: { name: "John Doe", email: "john@example.com" },
        currentPeriodEnd: new Date("2026-05-11T00:00:00Z"),
        ...overrides,
    };
}

function makeMockSubCheckoutSession(overrides: FixtureOverrides<CheckoutSessionDoc> = {}) {
    return {
        _id: "cs-sub-001",
        tenantId: SYSTEM_TENANT_ID,
        targetModel: "Subscription",
        targetId: "sub-001",
        providerSessionId: "I-399GFYB3AB01",
        status: "pending",
        ...overrides,
    };
}

function makeMockTenant(overrides: FixtureOverrides<TenantDoc> = {}) {
    return {
        _id: "tenant-001",
        status: "paused",
        ...overrides,
    };
}

describe("BILLING.SUBSCRIPTION.ACTIVATED", () => {
    const originalDefaultPlanId = process.env.SYSTEM_DEFAULT_PLAN_ID;

    beforeEach(() => {
        process.env.SYSTEM_DEFAULT_PLAN_ID = "plan-default-001";
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        process.env.SYSTEM_DEFAULT_PLAN_ID = originalDefaultPlanId;
        vi.restoreAllMocks();
    });

    // DB call sequence for a non-trial activation (Phase 2: cancel-before-activate):
    // 1. getDataFromDb subscriptions (read-only resolve)
    // 2. getDataFromDb checkoutSessions (read-only resolve)
    // 3. getDataFromDb subscriptions (old active subs — cancel BEFORE flip)
    //    → updateItemFromDb subscription (status → "active")
    //    → updateItemFromDb checkoutSession (status → "approved") [updateCheckoutSession=true]
    // 4. getDataFromDb tenants (updateTenantStatusFromPlan)
    //    → updateItemFromDb tenant (status → "active" if was "paused")
    //    → secureBroadcast tenant
    //    → secureBroadcast subscription
    //    → secureBroadcast checkoutSession

    it("activates subscription, approves checkout session, and unfreezes tenant", async () => {
        const sub = makeMockSubscription({ status: "pending_activation" });
        const cs = makeMockSubCheckoutSession();
        const tenant = makeMockTenant({ status: "paused" });

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "billing-subscription-activated",
            {
                getSequence: [
                    [cs],       // 1. checkoutSessions (Phase 3 fast path)
                    [sub],      // 2. subscription by _id
                    [],         // 3. no old active subscriptions
                    [tenant],   // 4. tenant lookup for status update
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.message).toBe("Subscription activated");

        // Subscription updated to active
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({ status: "active" }),
            }),
        );

        // Checkout session approved
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
                id: "cs-sub-001",
                data: expect.objectContaining({ status: "approved" }),
            }),
        );

        // Tenant unfrozen (paused → active)
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "tenants",
                id: "tenant-001",
                data: expect.objectContaining({ status: "active" }),
            }),
        );

        // No records created — activation only updates existing
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);

        // Broadcasts: tenant update + subscription update + checkoutSession update
        expect(secureBroadcast).toHaveBeenCalledTimes(3);
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "tenants",
                itemId: "tenant-001",
            }),
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                itemId: "sub-001",
            }),
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
                itemId: "cs-sub-001",
            }),
        );
    });

    it("clears trial flag and updates tenant on mid-trial upgrade", async () => {
        const trialSub = makeMockSubscription({
            status: "active",
            meta: { trial: { isTrial: true, startDate: "2026-04-01" } },
        });
        const cs = makeMockSubCheckoutSession();
        const tenant = makeMockTenant({ status: "paused" });

        const { response, mocks } = await runWebhookHandler(
            "billing-subscription-activated",
            {
                getSequence: [
                    [cs],       // 1. checkoutSessions (Phase 3 fast path)
                    [trialSub], // 2. subscription by _id
                    [],         // 3. no old active subs
                    [tenant],   // 4. tenant for updateTenantStatusFromPlan
                ],
            },
        );

        expect(response.status).toBe("processed");

        // Trial flag cleared (keep dates for analytics)
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({
                    "meta.trial.isTrial": false,
                }),
            }),
        );

        // Tenant still gets updated
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "tenants",
                id: "tenant-001",
                data: expect.objectContaining({ status: "active" }),
            }),
        );
    });

    it("cancels old active subscriptions for the same tenant", async () => {
        const newSub = makeMockSubscription({ status: "pending_activation" });
        const cs = makeMockSubCheckoutSession();
        const tenant = makeMockTenant({ status: "active" }); // already active → no-op
        const oldSub = {
            _id: "sub-old-001",
            parent_id: "tenant-001",
            status: "active",
        };

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "billing-subscription-activated",
            {
                getSequence: [
                    [cs],        // 1. checkoutSessions (Phase 3 fast path)
                    [newSub],    // 2. subscription by _id
                    [oldSub],    // 3. old active subscription found (cancel first)
                    [tenant],    // 4. tenant (already active → no update)
                ],
            },
        );

        expect(response.status).toBe("processed");

        // Old subscription cancelled
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-old-001",
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "cancelled" }),
                }),
            }),
        );

        // Broadcast for old sub cancellation
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                itemId: "sub-old-001",
            }),
        );
    });

    it("skips tenant update when already in correct status", async () => {
        const sub = makeMockSubscription({ status: "pending_activation" });
        const cs = makeMockSubCheckoutSession();
        const tenant = makeMockTenant({ status: "active" }); // already active

        const { mocks } = await runWebhookHandler(
            "billing-subscription-activated",
            {
                getSequence: [
                    [cs],
                    [sub],
                    [],         // no old subs
                    [tenant],   // already active → updateTenantStatusFromPlan is no-op
                ],
            },
        );

        // Tenant should NOT be updated (already active)
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({
                category: "tenants",
            }),
        );
    });

    it("is idempotent — replay produces same result with no creates", async () => {
        const sub = makeMockSubscription({ status: "active" }); // already active from prior run
        const cs = makeMockSubCheckoutSession({ status: "approved" }); // already approved
        const tenant = makeMockTenant({ status: "active" }); // already active

        const { response, mocks } = await runWebhookHandler(
            "billing-subscription-activated",
            {
                getSequence: [
                    [cs],
                    [sub],
                    [],         // no old subs (already cancelled)
                    [tenant],   // already active → no-op
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);

        // Tenant not updated (already active)
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({ category: "tenants" }),
        );
    });
});

describe("BILLING.SUBSCRIPTION.CANCELLED", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // DB call sequence:
    // 1. getDataFromDb subscriptions (updateSubscriptionFromWebhook)
    // 2. getDataFromDb checkoutSessions (find matching providerSessionId)
    //    → updateItemFromDb subscription with {} (empty data — no status change yet)
    // If cancelAt not set and currentPeriodEnd exists:
    //    → updateItemFromDb subscription with { cancelAt }
    //    → secureBroadcast subscription

    it("sets cancelAt to currentPeriodEnd — user keeps access until then", async () => {
        const periodEnd = new Date("2026-05-11T00:00:00Z");
        const sub = makeMockSubscription({
            status: "active",
            cancelAt: null,
            currentPeriodEnd: periodEnd,
        });
        const cs = makeMockSubCheckoutSession();

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "billing-subscription-cancelled",
            {
                getSequence: [
                    [cs],   // 1. checkoutSessions (Phase 3 fast path)
                    [sub],  // 2. subscription by _id
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.message).toBe(
            "Subscription will remain active until end of billing period",
        );

        // cancelAt set to currentPeriodEnd
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({
                    cancelAt: periodEnd,
                }),
            }),
        );

        // No records created
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);

        // Broadcast for subscription update
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                itemId: "sub-001",
            }),
        );
    });

    it("is idempotent — no update when cancelAt already set", async () => {
        const sub = makeMockSubscription({
            status: "active",
            cancelAt: new Date("2026-05-11T00:00:00Z"), // already set from prior run
            currentPeriodEnd: new Date("2026-05-11T00:00:00Z"),
        });
        const cs = makeMockSubCheckoutSession();

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "billing-subscription-cancelled",
            {
                getSequence: [
                    [cs],
                    [sub],
                ],
            },
        );

        expect(response.status).toBe("processed");

        // updateSubscriptionFromWebhook still updates with {} (always runs),
        // but the cancelAt update is skipped
        // Only 1 business updateItemFromDb call (the empty {} from updateSubscriptionFromWebhook)
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(1);

        // No broadcast since no meaningful update occurred
        expect(secureBroadcast).not.toHaveBeenCalled();
    });
});

describe("BILLING.SUBSCRIPTION.SUSPENDED", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // DB call sequence:
    // 1. getDataFromDb subscriptions
    // 2. getDataFromDb checkoutSessions
    //    → updateItemFromDb subscription (status → "suspended")
    //    → secureBroadcast subscription

    it("suspends subscription and broadcasts update", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession({
            providerSessionId: "I-PE7JWXKGVN0R", // matches suspended fixture
        });

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "billing-subscription-suspended",
            {
                getSequence: [
                    [cs],   // 1. checkoutSessions (Phase 3 fast path)
                    [sub],  // 2. subscription by _id
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.message).toBe("Subscription suspended");

        // Status updated to suspended
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                customUpdateField: { $set: expect.objectContaining({ status: "suspended" }) },
            }),
        );

        // No records created
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);

        // Exactly one broadcast for the subscription
        expect(secureBroadcast).toHaveBeenCalledTimes(1);
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "category:itemUpdated",
                category: "subscriptions",
                itemId: "sub-001",
            }),
        );
    });

    it("is idempotent — replay updates to same status with no creates", async () => {
        const sub = makeMockSubscription({ status: "suspended" }); // already suspended
        const cs = makeMockSubCheckoutSession({
            providerSessionId: "I-PE7JWXKGVN0R",
        });

        const { response, mocks } = await runWebhookHandler(
            "billing-subscription-suspended",
            {
                getSequence: [
                    [cs],
                    [sub],
                ],
            },
        );

        // Only an active subscription is suspended: a replay is a no-op.
        expect(response.status).toBe("ignored");
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({ category: "subscriptions" }),
        );
    });
});

describe("PAYMENT.SALE.COMPLETED", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // DB call sequence for first payment (status=payment_session_pending):
    // 1. getDataFromDb subscriptions (updateSubscriptionFromWebhook)
    // 2. getDataFromDb checkoutSessions
    //    → updateItemFromDb subscription with {} (from updateSubscriptionFromWebhook)
    // 3. Guard: status === "payment_session_pending"
    //    → updateItemFromDb subscription status → "pending_activation"
    //    → secureBroadcast subscription
    // 4. createRecurringInvoiceAndTransaction:
    //    4a. getDataFromDb transactions (idempotency check)
    //    4b. addItemToDb invoice
    //    4c. addItemToDb transaction
    //    4d. updateItemFromDb invoice (add transaction ref)
    //    4e. updateItemFromDb subscription (billing period dates)
    //
    // NOTE: The PAYMENT.SALE.COMPLETED fixture uses the PayPal v1 sale shape
    // (resource.amount.total / resource.amount.currency = "250.00" / "USD").
    // The parser reads it (regression: it used to read .value → amount 0).

    const mockRecurringInvoice = {
        _id: "inv-recurring-001",
        tenantId: SYSTEM_TENANT_ID,
        status: "paid",
        kind: "recurring",
    };

    const mockRecurringTransaction = {
        _id: "txn-recurring-001",
        tenantId: SYSTEM_TENANT_ID,
        transactionId: "6MG62750M0483321B",
        status: "paid",
    };

    it("moves subscription to pending_activation on first payment and creates invoice+transaction", async () => {
        const sub = makeMockSubscription({ status: "payment_session_pending" });
        const cs = makeMockSubCheckoutSession();

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "payment-sale-completed",
            {
                getSequence: [
                    [cs],   // 1. checkoutSessions (Phase 3 fast path)
                    [sub],  // 2. subscription by _id
                    [],     // 3. no existing transaction (idempotency)
                ],
                addSequence: [
                    mockRecurringInvoice,       // invoice creation
                    mockRecurringTransaction,   // transaction creation
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.message).toBe("Recurring payment processed");
        expect(response.transactionId).toBe("txn-recurring-001");

        // Subscription moved to pending_activation
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({ status: "pending_activation" }),
            }),
        );

        // Broadcast for status change
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                itemId: "sub-001",
            }),
        );

        // Invoice created as recurring
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                data: expect.objectContaining({
                    kind: "recurring",
                    parentModel: "Subscription",
                    parent_id: "sub-001",
                    status: "paid",
                    amountDue: 250,
                    currency: "USD",
                }),
            }),
        );

        // Transaction created
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                data: expect.objectContaining({
                    status: "paid",
                    transactionId: "6MG62750M0483321B",
                    amount: 250, // v1 sale shape: amount.total
                    provider: "paypal",
                }),
            }),
        );

        // Subscription billing period updated
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({
                    lastBilledAt: expect.any(Date),
                    currentPeriodStart: expect.any(Date),
                    currentPeriodEnd: expect.any(Date),
                }),
            }),
        );
    });

    it("does not change status on recurring payment when already active", async () => {
        const sub = makeMockSubscription({ status: "active" }); // already active

        const cs = makeMockSubCheckoutSession();

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "payment-sale-completed",
            {
                getSequence: [
                    [cs],
                    [sub],
                    [],     // no existing transaction
                ],
                addSequence: [
                    mockRecurringInvoice,
                    mockRecurringTransaction,
                ],
            },
        );

        expect(response.status).toBe("processed");

        // Should NOT have the pending_activation update
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                data: expect.objectContaining({ status: "pending_activation" }),
            }),
        );

        // No broadcast for status change (guard didn't trigger)
        // But subscription billing period update still happens
        expect(secureBroadcast).not.toHaveBeenCalled();
    });

    it("is idempotent — existing transaction returns existing records, no creates", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession();

        const existingInvoice = {
            _id: "inv-existing-001",
            status: "paid",
        };

        const { response, mocks } = await runWebhookHandler(
            "payment-sale-completed",
            {
                getSequence: [
                    [cs],                        // 1. checkoutSessions (Phase 3 fast path)
                    [sub],                       // 2. subscription by _id
                    [mockRecurringTransaction],  // 3. existing transaction found
                    [existingInvoice],           // 4. fetch invoice for existing transaction
                ],
            },
        );

        expect(response.status).toBe("processed");

        // No new records created
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);

        // No billing period update (skipped when idempotent)
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                data: expect.objectContaining({
                    lastBilledAt: expect.any(Date),
                }),
            }),
        );
    });
});

describe("Subscription lifecycle events (Phase 2)", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("BILLING.SUBSCRIPTION.EXPIRED → sets status to 'expired' with cancelAt", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession({
            providerSessionId: "I-PE7JWXKGVN0R",
        });

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "billing-subscription-expired",
            {
                getSequence: [[cs], [sub]],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.message).toBe("Subscription expired");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({
                    status: "expired",
                    cancelAt: expect.any(Date),
                }),
            }),
        );

        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                itemId: "sub-001",
            }),
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
    });

    it("BILLING.SUBSCRIPTION.PAYMENT.FAILED → sets status to 'suspended'", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession({
            providerSessionId: "I-PE7JWXKGVN0R",
        });

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "billing-subscription-payment-failed",
            {
                getSequence: [[cs], [sub]],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.message).toContain("payment failed");

        // Maps to "suspended" — the Subscription enum has no "past_due" state.
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                customUpdateField: { $set: expect.objectContaining({ status: "suspended" }) },
            }),
        );

        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                itemId: "sub-001",
            }),
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
    });
});

// ==================== PHASE 5: IDEMPOTENCY STRESS TESTS ====================

describe("Replay stress: subscription events (5 runs each)", () => {
    const originalDefaultPlanId = process.env.SYSTEM_DEFAULT_PLAN_ID;

    beforeEach(() => {
        process.env.SYSTEM_DEFAULT_PLAN_ID = "plan-default-001";
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        process.env.SYSTEM_DEFAULT_PLAN_ID = originalDefaultPlanId;
        vi.restoreAllMocks();
    });

    it("BILLING.SUBSCRIPTION.ACTIVATED — 5 replays produce consistent results, zero creates", async () => {
        const responses: PaypalWebhookHandlerResponse[] = [];

        for (let i = 0; i < 5; i++) {
            const { response, mocks } = await runWebhookHandler(
                "billing-subscription-activated",
                {
                    getSequence: [
                        [makeMockSubCheckoutSession({ status: "approved" })],
                        [makeMockSubscription({ status: "active" })],
                        [], // no old subs
                        [makeMockTenant({ status: "active" })],
                    ],
                },
            );

            responses.push(response);
            expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        }

        // All 5 responses identical
        for (const r of responses) {
            expect(r).toEqual(responses[0]);
        }
        expect(responses[0]!.status).toBe("processed");
    });

    it("BILLING.SUBSCRIPTION.CANCELLED — 5 replays produce consistent results, zero creates", async () => {
        const responses: PaypalWebhookHandlerResponse[] = [];

        for (let i = 0; i < 5; i++) {
            const { response, mocks } = await runWebhookHandler(
                "billing-subscription-cancelled",
                {
                    getSequence: [
                        [makeMockSubCheckoutSession()],
                        [makeMockSubscription({
                            status: "active",
                            cancelAt: new Date("2026-05-11T00:00:00Z"),
                            currentPeriodEnd: new Date("2026-05-11T00:00:00Z"),
                        })],
                    ],
                },
            );

            responses.push(response);
            expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        }

        for (const r of responses) {
            expect(r).toEqual(responses[0]);
        }
        expect(responses[0]!.status).toBe("processed");
    });

    it("BILLING.SUBSCRIPTION.SUSPENDED — 5 replays produce consistent results, zero creates", async () => {
        const responses: PaypalWebhookHandlerResponse[] = [];

        for (let i = 0; i < 5; i++) {
            const { response, mocks } = await runWebhookHandler(
                "billing-subscription-suspended",
                {
                    getSequence: [
                        [makeMockSubCheckoutSession({ providerSessionId: "I-PE7JWXKGVN0R" })],
                        [makeMockSubscription({ status: "suspended" })],
                    ],
                },
            );

            responses.push(response);
            expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        }

        for (const r of responses) {
            expect(r).toEqual(responses[0]);
        }
        expect(responses[0]!.status).toBe("ignored"); // already suspended: no-op
    });

    it("PAYMENT.SALE.COMPLETED — 5 replays with existing transaction, zero creates", async () => {
        const existingTxn = {
            _id: "txn-recurring-001",
            transactionId: "6MG62750M0483321B",
            invoiceId: "inv-recurring-001",
            status: "paid",
        };
        const existingInvoice = { _id: "inv-recurring-001", status: "paid" };
        const responses: PaypalWebhookHandlerResponse[] = [];

        for (let i = 0; i < 5; i++) {
            const { response, mocks } = await runWebhookHandler(
                "payment-sale-completed",
                {
                    getSequence: [
                        [makeMockSubCheckoutSession()],
                        [makeMockSubscription({ status: "active" })],
                        [existingTxn],      // existing transaction found
                        [existingInvoice],  // existing invoice fetched
                    ],
                },
            );

            responses.push(response);
            expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        }

        for (const r of responses) {
            expect(r).toEqual(responses[0]);
        }
        expect(responses[0]!.status).toBe("processed");
    });
});

describe("Replay stress: capture events (5 runs each)", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("PAYMENT.CAPTURE.COMPLETED — 5 replays with existing transaction, zero creates", async () => {
        const invoice = makeMockInvoice();
        const existingTxn = makeMockTransaction();
        const cs = makeMockCheckoutSession();
        const responses: PaypalWebhookHandlerResponse[] = [];

        for (let i = 0; i < 5; i++) {
            const { response, mocks } = await runWebhookHandler(
                "payment-capture-completed",
                {
                    getSequence: [
                        [invoice],      // handler: fetch invoice
                        [invoice],      // processPaymentWebhook: validate
                        [existingTxn],  // existing transaction found
                        [cs],           // checkout sessions
                    ],
                },
            );

            responses.push(response);
            expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        }

        for (const r of responses) {
            expect(r).toEqual(responses[0]);
        }
        expect(responses[0]!.status).toBe("processed");
    });

    it("PAYMENT.CAPTURE.DENIED — 5 replays with existing transaction, zero creates", async () => {
        const invoice = makeMockInvoice();
        const existingTxn = makeMockTransaction({
            _id: "txn-denied-001",
            transactionId: "1YH34677BD7819356",
            status: "failed",
        });
        const responses: PaypalWebhookHandlerResponse[] = [];

        for (let i = 0; i < 5; i++) {
            const { response, mocks } = await runWebhookHandler(
                "payment-capture-denied",
                {
                    getSequence: [
                        [invoice],      // handler: fetch invoice
                        [invoice],      // processPaymentWebhook: validate
                        [existingTxn],  // existing transaction found
                        [],             // determineInvoiceStatus
                    ],
                },
            );

            responses.push(response);
            expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        }

        for (const r of responses) {
            expect(r).toEqual(responses[0]);
        }
        expect(responses[0]!.status).toBe("processed");
    });
});

describe("Out-of-order event delivery", () => {
    const originalDefaultPlanId = process.env.SYSTEM_DEFAULT_PLAN_ID;

    beforeEach(() => {
        process.env.SYSTEM_DEFAULT_PLAN_ID = "plan-default-001";
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        process.env.SYSTEM_DEFAULT_PLAN_ID = originalDefaultPlanId;
        vi.restoreAllMocks();
    });

    it("CANCELLED before ACTIVATED — both process without error", async () => {
        // Scenario: PayPal delivers CANCELLED before ACTIVATED (network reordering).
        // The subscription exists but hasn't been activated yet.

        // Step 1: CANCELLED arrives first — sub is in payment_session_pending
        const subBeforeActivation = makeMockSubscription({
            status: "payment_session_pending",
            cancelAt: null,
            currentPeriodEnd: new Date("2026-05-11T00:00:00Z"),
        });
        const cs = makeMockSubCheckoutSession();

        const cancelResult = await runWebhookHandler(
            "billing-subscription-cancelled",
            {
                getSequence: [
                    [cs],
                    [subBeforeActivation],
                ],
            },
        );

        expect(cancelResult.response.status).toBe("processed");
        // CANCELLED sets cancelAt even though sub isn't activated yet
        expect(cancelResult.mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                data: expect.objectContaining({
                    cancelAt: new Date("2026-05-11T00:00:00Z"),
                }),
            }),
        );

        // Step 2: ACTIVATED arrives later — sub now has cancelAt from step 1
        // but handler doesn't know about the prior cancellation
        const subWithCancelAt = makeMockSubscription({
            status: "payment_session_pending",
            cancelAt: new Date("2026-05-11T00:00:00Z"), // set by prior CANCELLED
        });
        const tenant = makeMockTenant({ status: "paused" });

        const activateResult = await runWebhookHandler(
            "billing-subscription-activated",
            {
                getSequence: [
                    [cs],
                    [subWithCancelAt],
                    [], // no old subs
                    [tenant],
                ],
            },
        );

        expect(activateResult.response.status).toBe("processed");
        // ACTIVATED does NOT clear cancelAt — the subscription will be active
        // but scheduled for cancellation. This is a known edge case:
        // the subscription activates with a pre-existing cancelAt.
        // In practice PayPal won't send CANCELLED before ACTIVATED,
        // but the handler is safe (no crash, no duplicate writes).
        expect(businessAddCalls(activateResult.mocks.addItemToDb)).toHaveLength(0);
    });

    it("SUSPENDED before ACTIVATED — both process without error", async () => {
        // Scenario: SUSPENDED arrives before ACTIVATED.

        // Step 1: SUSPENDED arrives — sets status to "suspended"
        const subPreActivation = makeMockSubscription({ status: "active" });
        const csSuspended = makeMockSubCheckoutSession({
            providerSessionId: "I-PE7JWXKGVN0R",
        });

        const suspendResult = await runWebhookHandler(
            "billing-subscription-suspended",
            {
                getSequence: [
                    [csSuspended],
                    [subPreActivation],
                ],
            },
        );

        expect(suspendResult.response.status).toBe("processed");

        // Step 2: ACTIVATED arrives — overrides suspended with active
        const subSuspended = makeMockSubscription({ status: "suspended" });
        const csActivated = makeMockSubCheckoutSession();
        const tenant = makeMockTenant({ status: "paused" });

        const activateResult = await runWebhookHandler(
            "billing-subscription-activated",
            {
                getSequence: [
                    [csActivated],
                    [subSuspended],
                    [], // no old subs
                    [tenant],
                ],
            },
        );

        expect(activateResult.response.status).toBe("processed");
        // Status follows money, not event order: ACTIVATED alone (no payment
        // covering the current period) records the authorization only.
        expect(activateResult.mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                data: expect.objectContaining({ status: "active" }),
            }),
        );
        expect(businessAddCalls(activateResult.mocks.addItemToDb)).toHaveLength(0);
    });

    it("PAYMENT.SALE.COMPLETED before ACTIVATED — payment processes, activation follows", async () => {
        // Scenario: first payment arrives before ACTIVATED webhook.

        // Step 1: SALE.COMPLETED — first payment, sub is payment_session_pending
        const sub = makeMockSubscription({ status: "payment_session_pending" });
        const cs = makeMockSubCheckoutSession();
        const mockInv = { _id: "inv-r-001", status: "paid" };
        const mockTxn = { _id: "txn-r-001", transactionId: "6MG62750M0483321B", status: "paid" };

        const saleResult = await runWebhookHandler(
            "payment-sale-completed",
            {
                getSequence: [
                    [cs],
                    [sub],
                    [],  // no existing transaction
                ],
                addSequence: [mockInv, mockTxn],
            },
        );

        expect(saleResult.response.status).toBe("processed");
        // Sub moved to pending_activation
        expect(saleResult.mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                data: expect.objectContaining({ status: "pending_activation" }),
            }),
        );

        // Step 2: ACTIVATED arrives — sub is now pending_activation
        const subPendingActivation = makeMockSubscription({ status: "pending_activation" });
        const tenant = makeMockTenant({ status: "paused" });

        const activateResult = await runWebhookHandler(
            "billing-subscription-activated",
            {
                getSequence: [
                    [cs],
                    [subPendingActivation],
                    [], // no old subs
                    [tenant],
                ],
            },
        );

        expect(activateResult.response.status).toBe("processed");
        expect(activateResult.mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                data: expect.objectContaining({ status: "active" }),
            }),
        );
    });
});

// ==================== PHASE 3: LOOKUP PATH TESTS ====================

describe("updateSubscriptionFromWebhook lookup (Phase 3)", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("fast path: resolves via providerSessionId with a single checkoutSessions + subscriptions query", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession({
            providerSessionId: "I-PE7JWXKGVN0R",
        });

        const { response, mocks } = await runWebhookHandler(
            "billing-subscription-suspended",
            {
                getSequence: [
                    [cs],   // fast path: checkoutSessions by providerSessionId
                    [sub],  // subscription by _id
                ],
            },
        );

        expect(response.status).toBe("processed");

        // Exactly 2 lookup calls — no fallback iterate-all (later reads are
        // the paid-period check on invoices / transactions).
        expect(lookupCalls(mocks.getDataFromDb)).toBe(2);
        expect(mocks.getDataFromDb).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                category: "checkoutSessions",
                data: expect.objectContaining({
                    providerSessionId: "I-PE7JWXKGVN0R",
                }),
            }),
        );
        expect(mocks.getDataFromDb).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                category: "subscriptions",
                data: expect.objectContaining({ _id: cs.targetId }),
            }),
        );
    });

    it("fallback path: when no CheckoutSession carries providerSessionId, iterates subscriptions to resolve", async () => {
        // Fast path misses (empty checkoutSessions result on the providerSessionId query).
        // Fallback iterates all subs for the tenant and probes checkoutSessions per sub.
        const sub = makeMockSubscription({ status: "active" });
        const legacyCs = makeMockSubCheckoutSession({
            providerSessionId: "I-PE7JWXKGVN0R",
        });

        const { response, mocks } = await runWebhookHandler(
            "billing-subscription-suspended",
            {
                getSequence: [
                    [],          // fast path miss: no CS with this providerSessionId
                    [sub],       // fallback: subscriptions for tenant
                    [legacyCs],  // fallback probe: CS for sub_id matches providerSessionId
                ],
            },
        );

        expect(response.status).toBe("processed");

        // Verify the fallback probe ran against the subscription.
        expect(lookupCalls(mocks.getDataFromDb)).toBe(3);
        expect(mocks.getDataFromDb).toHaveBeenNthCalledWith(
            3,
            expect.objectContaining({
                category: "checkoutSessions",
                data: expect.objectContaining({
                    targetModel: "Subscription",
                    targetId: sub._id,
                    providerSessionId: "I-PE7JWXKGVN0R",
                }),
            }),
        );

        // Subscription was resolved and updated via the fallback path.
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                customUpdateField: { $set: expect.objectContaining({ status: "suspended" }) },
            }),
        );
    });
});

/** getDataFromDb calls of the subscription lookup (checkoutSessions / subscriptions). */
function lookupCalls(getDataFromDb: { mock: { calls: unknown[][] } }): number {
    return getDataFromDb.mock.calls.filter(([query]) => {
        const category = (query as { category?: string }).category;
        return category === "checkoutSessions" || category === "subscriptions";
    }).length;
}

// ==================== PHASE 4: REFUND + REVERSAL TESTS ====================

describe("Refund + reversal events (Phase 4)", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // PAYMENT.CAPTURE.REFUNDED: resource.capture_id points to the original
    // capture's transactionId (stored on the Transaction).
    it("PAYMENT.CAPTURE.REFUNDED → marks transaction and invoice refunded, broadcasts both", async () => {
        const transaction = {
            _id: "txn-ref-001",
            tenantId: "aaa111222333444555666001",
            transactionId: "5LK72275CG489890D", // matches fixture resource.capture_id
            invoiceId: "inv-ref-001",
            status: "paid",
        };
        const invoice = {
            _id: "inv-ref-001",
            tenantId: "aaa111222333444555666001",
            status: "paid",
        };

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "payment-capture-refunded",
            {
                getSequence: [
                    [transaction], // lookup by capture_id
                    [invoice],     // lookup by transaction.invoiceId
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.message).toBe("Refund processed");
        expect(response.invoiceStatus).toBe("refunded");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn-ref-001",
                data: expect.objectContaining({ status: "refunded" }),
            }),
        );
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                id: "inv-ref-001",
                data: expect.objectContaining({ status: "refunded" }),
            }),
        );

        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                itemId: "txn-ref-001",
            }),
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                itemId: "inv-ref-001",
            }),
        );

        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
    });

    // PAYMENT.REFUND.COMPLETED: the fixture carries no capture_id and no
    // "up" link, so the handler falls back to resource.id for lookup.
    it("PAYMENT.REFUND.COMPLETED → marks transaction and invoice refunded using resource.id fallback", async () => {
        const transaction = {
            _id: "txn-ref-002",
            tenantId: "aaa111222333444555666001",
            transactionId: "82V6065912230035R", // matches fixture resource.id
            invoiceId: "inv-ref-002",
            status: "paid",
        };
        const invoice = {
            _id: "inv-ref-002",
            tenantId: "aaa111222333444555666001",
            status: "paid",
        };

        const { response, mocks } = await runWebhookHandler(
            "payment-refund-completed",
            {
                getSequence: [
                    [transaction],
                    [invoice],
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.invoiceStatus).toBe("refunded");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                data: expect.objectContaining({ status: "refunded" }),
            }),
        );
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                data: expect.objectContaining({ status: "refunded" }),
            }),
        );
    });

    it("PAYMENT.CAPTURE.REVERSED → marks transaction failed, does NOT touch invoice", async () => {
        const transaction = {
            _id: "txn-rev-001",
            tenantId: "aaa111222333444555666001",
            transactionId: "1RJ65796SJ857301V", // matches fixture resource.id
            invoiceId: "inv-rev-001",
            status: "paid",
        };

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "payment-capture-reversed",
            {
                getSequence: [
                    [transaction],
                ],
            },
        );

        expect(response.status).toBe("processed");
        expect(response.message).toBe("Payment reversal recorded");

        // Transaction flipped to failed
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn-rev-001",
                data: expect.objectContaining({ status: "failed" }),
            }),
        );

        // Invoice is NOT updated — reversal doesn't run the refund path
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({ category: "invoices" }),
        );

        // Only the transaction broadcast, no invoice broadcast
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                itemId: "txn-rev-001",
            }),
        );
        expect(secureBroadcast).not.toHaveBeenCalledWith(
            expect.objectContaining({ category: "invoices" }),
        );
    });

    it("refund replay: already-refunded transaction short-circuits with no writes", async () => {
        const refundedTxn = {
            _id: "txn-ref-003",
            tenantId: "aaa111222333444555666001",
            transactionId: "5LK72275CG489890D",
            invoiceId: "inv-ref-003",
            status: "refunded",
        };

        const { response, mocks, secureBroadcast } = await runWebhookHandler(
            "payment-capture-refunded",
            {
                getSequence: [[refundedTxn]],
            },
        );

        expect(response.status).toBe("already_processed");
        expect(response.invoiceStatus).toBe("refunded");

        // No writes, no broadcasts
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(secureBroadcast).not.toHaveBeenCalled();
    });

    it("refund with no matching transaction → throws (provider retries) without writes", async () => {
        freezeAtFixtureTime("payment-capture-refunded");
        await expect(
            runWebhookHandler("payment-capture-refunded", {
                getSequence: [[]], // no transaction found
            }),
        ).rejects.toThrow("Transaction not found for refund");
        vi.useRealTimers();
    });
});

describe("WebhookEvent dedup (Phase 1.1)", () => {
    it("duplicate providerEventId → returns already_processed with zero business writes or broadcasts", async () => {
        const event = loadPaypalFixture(
            "payment-capture-completed",
        ) as PayPalWebhookEvent;
        const mocks = makeDbMocks();

        // Simulate Mongo unique-index collision on the webhookEvents insert.
        const duplicateError = Object.assign(new Error("duplicate key"), { code: 11000 });
        mocks.addItemToDb.mockImplementation(async (args: unknown) => {
            if (categoryOf(args) === "webhookEvents") {
                throw duplicateError;
            }
            return undefined as never;
        });

        const secureBroadcast = vi.fn();
        const deps: PaypalWebhookHandlerDeps = {
            getDataFromDb: mocks.getDataFromDb,
            addItemToDb: mocks.addItemToDb,
            updateItemFromDb: mocks.updateItemFromDb,
            secureBroadcast,
            mapPaymentStatus: (status: string) =>
                status.toUpperCase() === "COMPLETED" ? "paid" : "pending",
            authority: fixtureAuthority,
        };

        const response = await processPaypalWebhookEvent(
            { event, systemTenantId: SYSTEM_TENANT_ID, models: MODELS },
            deps,
        );

        expect(response.status).toBe("already_processed");

        // Exactly one attempt (the dedup insert) and nothing else.
        expect(mocks.addItemToDb).toHaveBeenCalledTimes(1);
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "webhookEvents" }),
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
        expect(secureBroadcast).not.toHaveBeenCalled();
        // Only the claim-status lookup (no business reads).
        expect(mocks.getDataFromDb).toHaveBeenCalledTimes(1);
        expect(mocks.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "webhookEvents" }),
        );
    });
});

// ==================== PHASE 2: parseWebhookEvent canonical type mapping ====================

describe("PayPalProvider.parseWebhookEvent — canonical event type mapping (Phase 2)", () => {
    it.each([
        ["BILLING.SUBSCRIPTION.ACTIVATED",     "subscription.activated"],
        ["BILLING.SUBSCRIPTION.CANCELLED",     "subscription.cancelled"],
        ["BILLING.SUBSCRIPTION.SUSPENDED",     "subscription.suspended"],
        ["BILLING.SUBSCRIPTION.PAYMENT.FAILED","subscription.payment_failed"],
        ["BILLING.SUBSCRIPTION.EXPIRED",       "subscription.expired"],
        ["PAYMENT.SALE.COMPLETED",             "subscription.payment_completed"],
        ["PAYMENT.CAPTURE.COMPLETED",          "payment.completed"],
        ["PAYMENT.CAPTURE.DENIED",             "payment.failed"],
        ["PAYMENT.CAPTURE.DECLINED",           "payment.failed"],
        ["PAYMENT.CAPTURE.REFUNDED",           "payment.refunded"],
        ["PAYMENT.REFUND.COMPLETED",           "payment.refunded"],
        ["PAYMENT.CAPTURE.REVERSED",           "payment.reversed"],
        ["BILLING.SUBSCRIPTION.CREATED",       "ignored"],
        ["UNKNOWN.EVENT.TYPE",                 "ignored"],
    ])(
        "maps PayPal '%s' → canonical type '%s'",
        async (paypalEventType, expectedCanonicalType) => {
            // Build a minimal synthetic PayPal event body for parseWebhookEvent.
            const syntheticEvent = {
                id: `evt-test-${paypalEventType}`,
                event_type: paypalEventType,
                resource: {
                    id: "I-TESTSUBID",
                    billing_agreement_id: "I-BILLAGREEMENT",
                    amount: { value: "10.00", currency_code: "USD" },
                    custom_id: `${SYSTEM_TENANT_ID}:ref-001`,
                },
            };

            // Construct a minimal PayPalProvider — credentials are not used
            // by parseWebhookEvent (it only branches on event_type).
            const { PayPalProvider } = await import("../providers/paypal");
            const provider = new PayPalProvider(
                { pp_client_id: "test-id", pp_client_secret: "test-secret" },
                SYSTEM_TENANT_ID,
                "sandbox"
            );

            const canonical = await provider.parseWebhookEvent(
                {}, // headers (not used for type mapping)
                syntheticEvent,
                {
                    systemTenantId: SYSTEM_TENANT_ID,
                    models: MODELS,
                    getDataFromDb: vi.fn(),
                }
            );

            expect(canonical.type).toBe(expectedCanonicalType);
            expect(canonical.tenantId).toBe(SYSTEM_TENANT_ID);
            expect(canonical.providerEventId).toBe(syntheticEvent.id);
        }
    );
});

export { runWebhookHandler, SYSTEM_TENANT_ID, MODELS };
export type { RunWebhookHandlerOptions, RunWebhookHandlerResult };
