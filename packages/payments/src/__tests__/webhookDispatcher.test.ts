/**
 * Tests for the provider-agnostic webhook dispatcher (Phase 2).
 *
 * Each test provides a CanonicalPaymentEvent and fully-mocked DB deps,
 * then asserts the correct DB operations, idempotency behavior, and
 * status transitions.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeDbMocks, type DbMocks } from "@moix197/test-utils/mocks";
import {
    dispatchWebhookEvent,
    RetryableWebhookError,
    type WebhookDispatchDeps,
    type WebhookDispatchResult,
} from "../helpers/webhookDispatcher";
import type { CanonicalPaymentEvent } from "../interface";
import type { WebhookAuthority } from "../helpers/webhookAuthority";

import type { WebhookEventDoc, CheckoutSessionDoc, InvoiceDoc, SubscriptionDoc, TenantDoc, TransactionDoc } from "../documents";
import { businessCalls, categoryOf, withoutStoredProviderIds, type FixtureOverrides } from "./fakeDb";
import type { PaymentStatus } from "@moix197/helpers";

// ==================== CONSTANTS ====================

const SYSTEM_TENANT_ID = "system-tenant-000";
const MODELS = {};
const PROVIDER_NAME = "paypal";

// ==================== HELPERS ====================

const businessAddCalls = businessCalls;
const businessUpdateCalls = businessCalls;

/** Every write to a tenant-scoped model carries the event's (system) tenant in its filter. */
type WriteArgs = { category?: string; filterValues?: { tenantId?: unknown } };
function expectWritesPinnedToTenant(mocks: { updateItemFromDb: { mock: { calls: unknown[][] } } }) {
    const scoped = (mocks.updateItemFromDb.mock.calls as [WriteArgs][]).filter(([a]) => a?.category !== "tenants");
    expect(scoped.length).toBeGreaterThan(0);
    for (const [args] of scoped) {
        expect(args.filterValues?.tenantId, `${args.category} write`).toBe(SYSTEM_TENANT_ID);
    }
}

function makeBaseEvent(
    overrides: Partial<CanonicalPaymentEvent> = {}
): CanonicalPaymentEvent {
    return {
        type: "ignored",
        tenantId: SYSTEM_TENANT_ID,
        providerEventId: "evt-001",
        raw: {},
        ...overrides,
    };
}

interface RunDispatchOptions {
    getSequence?: unknown[];
    addReturn?: unknown;
    addSequence?: unknown[];
    updateReturn?: unknown;
    mapPaymentStatus?: (s: string) => PaymentStatus;
    authority?: WebhookAuthority;
    retryWindowMs?: number;
}

/** Authority of a verifying account owned by `ownerTenantId` (that tenant only). */
function ownerAuthority(ownerTenantId: string, merchantAccountId = "ma-001"): WebhookAuthority {
    return {
        provider: PROVIDER_NAME,
        merchantAccountId,
        ownerTenantId,
        canAffectTenant: async (tenantId) => tenantId === ownerTenantId,
    };
}

interface RunDispatchResult {
    result: WebhookDispatchResult;
    mocks: DbMocks;
    secureBroadcast: ReturnType<typeof vi.fn>;
}

async function runDispatch(
    event: CanonicalPaymentEvent,
    options: RunDispatchOptions = {}
): Promise<RunDispatchResult> {
    const mocks = makeDbMocks();

    if (options.getSequence) {
        for (const value of options.getSequence) {
            mocks.getDataFromDb.mockResolvedValueOnce(value as never);
        }
    }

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

    const deps: WebhookDispatchDeps = {
        getDataFromDb: withoutStoredProviderIds(mocks.getDataFromDb),
        addItemToDb: mocks.addItemToDb,
        updateItemFromDb: mocks.updateItemFromDb,
        secureBroadcast,
        mapPaymentStatus: options.mapPaymentStatus,
        models: MODELS,
        authority: options.authority,
        retryWindowMs: options.retryWindowMs,
    };

    const result = await dispatchWebhookEvent(event, deps, PROVIDER_NAME);
    return { result, mocks, secureBroadcast };
}

// ==================== FIXTURES ====================

function makeMockSubscription(overrides: FixtureOverrides<SubscriptionDoc> = {}) {
    return {
        _id: "sub-001",
        parent_id: "tenant-001",
        status: "payment_session_pending",
        planId: "plan-paid-001",
        interval: "month",
        intervalCount: 1,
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

function makeMockInvoice(overrides: FixtureOverrides<InvoiceDoc> = {}) {
    return {
        _id: "inv-001",
        tenantId: SYSTEM_TENANT_ID,
        status: "pending",
        transactions: [],
        payerCustomerId: "cust-001",
        billToEmail: "buyer@example.com",
        ...overrides,
    };
}

function makeMockTransaction(overrides: FixtureOverrides<TransactionDoc> = {}) {
    return {
        _id: "txn-001",
        tenantId: SYSTEM_TENANT_ID,
        transactionId: "CAPTURE-001",
        status: "paid",
        invoiceId: "inv-001",
        ...overrides,
    };
}

// ==================== DEDUP / IDEMPOTENCY ====================

describe("dispatchWebhookEvent — dedup (idempotency)", () => {
    it("duplicate providerEventId → returns already_processed with zero business writes", async () => {
        const event = makeBaseEvent({ type: "ignored" });
        const mocks = makeDbMocks();

        const duplicateError = Object.assign(new Error("duplicate key"), { code: 11000 });
        mocks.addItemToDb.mockImplementation(async (args: unknown) => {
            if (categoryOf(args) === "webhookEvents") throw duplicateError;
            return undefined as never;
        });

        const secureBroadcast = vi.fn();
        const deps: WebhookDispatchDeps = {
            getDataFromDb: mocks.getDataFromDb,
            addItemToDb: mocks.addItemToDb,
            updateItemFromDb: mocks.updateItemFromDb,
            secureBroadcast,
            models: MODELS,
        };

        const result = await dispatchWebhookEvent(event, deps, PROVIDER_NAME);

        expect(result.status).toBe("already_processed");
        expect(mocks.addItemToDb).toHaveBeenCalledTimes(1);
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "webhookEvents" })
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
        expect(secureBroadcast).not.toHaveBeenCalled();
    });

    it("non-11000 addItemToDb error is re-thrown", async () => {
        const event = makeBaseEvent({ type: "ignored" });
        const mocks = makeDbMocks();

        const dbError = new Error("DB connection lost");
        mocks.addItemToDb.mockImplementation(async (args: unknown) => {
            if (categoryOf(args) === "webhookEvents") throw dbError;
            return undefined as never;
        });

        const deps: WebhookDispatchDeps = {
            getDataFromDb: mocks.getDataFromDb,
            addItemToDb: mocks.addItemToDb,
            updateItemFromDb: mocks.updateItemFromDb,
            secureBroadcast: vi.fn(),
            models: MODELS,
        };

        await expect(
            dispatchWebhookEvent(event, deps, PROVIDER_NAME)
        ).rejects.toThrow("DB connection lost");
    });

    // Regression: a processing failure must not leave the dedup claim behind,
    // otherwise the provider's retry hits the unique index and is acknowledged
    // as `already_processed` — the event is silently lost.
    function makeFailingDeps(deleteItemFromDb?: WebhookDispatchDeps["deleteItemFromDb"]) {
        const mocks = makeDbMocks();
        mocks.addItemToDb.mockImplementation(async (args: unknown) => {
            if (categoryOf(args) === "webhookEvents") return { _id: "wh-evt-stub" } as never;
            return undefined as never;
        });
        // subscription lookup misses → dispatcher throws "Subscription not found"
        mocks.getDataFromDb.mockResolvedValue([] as never);
        const deps: WebhookDispatchDeps = {
            getDataFromDb: mocks.getDataFromDb,
            addItemToDb: mocks.addItemToDb,
            updateItemFromDb: mocks.updateItemFromDb,
            secureBroadcast: vi.fn(),
            deleteItemFromDb,
            models: MODELS,
        };
        const event = makeBaseEvent({
            type: "subscription.payment_failed",
            subscriptionId: "sub-not-found",
        });
        return { mocks, deps, event };
    }

    it("releases the dedup claim when processing throws so the retry is reprocessed", async () => {
        const deleteItemFromDb = vi.fn().mockResolvedValue({ deletedCount: 1 });
        const { mocks, deps, event } = makeFailingDeps(deleteItemFromDb);

        await expect(
            dispatchWebhookEvent(event, deps, PROVIDER_NAME)
        ).rejects.toThrow(/Subscription not found/);

        expect(deleteItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "webhookEvents", id: "wh-evt-stub" })
        );
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({ category: "webhookEvents" })
        );
    });

    it("falls back to marking the claim failed when releasing it fails", async () => {
        const deleteItemFromDb = vi.fn().mockRejectedValue(new Error("delete failed"));
        const { mocks, deps, event } = makeFailingDeps(deleteItemFromDb);

        await expect(
            dispatchWebhookEvent(event, deps, PROVIDER_NAME)
        ).rejects.toThrow(/Subscription not found/);

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "webhookEvents",
                data: { resultStatus: "failed" },
            })
        );
    });
});

// ==================== subscription.activated ====================

describe("subscription.activated", () => {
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

    it("activates subscription, approves checkout session, unfreezes tenant", async () => {
        const sub = makeMockSubscription({ status: "pending_activation" });
        const cs = makeMockSubCheckoutSession();
        const tenant = makeMockTenant({ status: "paused" });

        const event = makeBaseEvent({
            type: "subscription.activated",
            providerSubscriptionId: cs.providerSessionId ?? undefined,
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [
                [cs],     // checkoutSessions fast-path
                [sub],    // subscription by _id
                [],       // no old active subs
                [tenant], // tenant for status update
            ],
        });

        expect(result.status).toBe("processed");
        expect(result.message).toBe("Subscription activated");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({ status: "active" }),
            })
        );
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
                id: "cs-sub-001",
                data: expect.objectContaining({ status: "approved" }),
            })
        );
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "tenants",
                id: "tenant-001",
                data: expect.objectContaining({ status: "active" }),
            })
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(secureBroadcast).toHaveBeenCalledTimes(3);
        expectWritesPinnedToTenant(mocks);
    });
});

// ==================== M11: claim reclaim + activation guard ====================

describe("dispatchWebhookEvent — duplicate claim handling (M11)", () => {
    function makeDupDeps(existing: Partial<WebhookEventDoc> | null, updateResult: unknown = { matchedCount: 1 }) {
        const mocks = makeDbMocks();
        const dup = Object.assign(new Error("duplicate key"), { code: 11000 });
        mocks.addItemToDb.mockImplementation(async (args: unknown) => {
            if (categoryOf(args) === "webhookEvents") throw dup;
            return undefined as never;
        });
        mocks.getDataFromDb.mockImplementation(async (args: unknown) =>
            (categoryOf(args) === "webhookEvents" ? (existing ? [existing] : []) : []) as never
        );
        mocks.updateItemFromDb.mockResolvedValue(updateResult as never);
        const deps: WebhookDispatchDeps = {
            getDataFromDb: mocks.getDataFromDb,
            addItemToDb: mocks.addItemToDb,
            updateItemFromDb: mocks.updateItemFromDb,
            secureBroadcast: vi.fn(),
            models: MODELS,
        };
        return { mocks, deps };
    }
    const ignored = makeBaseEvent({ type: "ignored" });
    const webhookEventUpdates = (m: DbMocks["updateItemFromDb"]) =>
        m.mock.calls.filter(([a]) => categoryOf(a) === "webhookEvents");

    it("a successfully processed event is acknowledged as already_processed", async () => {
        const { mocks, deps } = makeDupDeps({
            _id: "wh-1", resultStatus: "success", processedAt: new Date(),
        });

        const result = await dispatchWebhookEvent(ignored, deps, PROVIDER_NAME);

        expect(result.status).toBe("already_processed");
        expect(webhookEventUpdates(mocks.updateItemFromDb)).toHaveLength(0);
    });

    it("a claim left `failed` is taken over (CAS) and the event reprocessed", async () => {
        const processedAt = new Date("2026-01-01T00:00:00Z");
        const { mocks, deps } = makeDupDeps({ _id: "wh-1", resultStatus: "failed", processedAt });

        const result = await dispatchWebhookEvent(ignored, deps, PROVIDER_NAME);

        expect(result.status).toBe("ignored"); // processed by the inner dispatcher
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "webhookEvents",
                id: "wh-1",
                data: expect.objectContaining({ resultStatus: "processing" }),
                filterValues: { tenantId: SYSTEM_TENANT_ID, resultStatus: "failed", processedAt },
            })
        );
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "webhookEvents", data: { resultStatus: "success" } })
        );
    });

    it("a stale `processing` claim (crashed attempt) is taken over", async () => {
        const { mocks, deps } = makeDupDeps({
            _id: "wh-1",
            resultStatus: "processing",
            processedAt: new Date(Date.now() - 60 * 60 * 1000),
        });

        const result = await dispatchWebhookEvent(ignored, deps, PROVIDER_NAME);

        expect(result.status).toBe("ignored");
        expect(webhookEventUpdates(mocks.updateItemFromDb).length).toBeGreaterThan(0);
    });

    it("a fresh in-flight claim throws (non-2xx → provider retries) without business writes", async () => {
        const { mocks, deps } = makeDupDeps({
            _id: "wh-1", resultStatus: "processing", processedAt: new Date(),
        });

        await expect(dispatchWebhookEvent(ignored, deps, PROVIDER_NAME)).rejects.toThrow(
            /already being processed/
        );
        expect(mocks.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("losing the takeover race throws instead of double-processing", async () => {
        const { mocks, deps } = makeDupDeps(
            { _id: "wh-1", resultStatus: "failed", processedAt: new Date(0) },
            { matchedCount: 0 }
        );

        await expect(dispatchWebhookEvent(ignored, deps, PROVIDER_NAME)).rejects.toThrow(
            /already being processed/
        );
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
    });
});

describe("subscription.activated — never resurrects an ended subscription (M11)", () => {
    it.each<SubscriptionDoc["status"]>(["cancelled", "expired"])("a %s subscription stays ended; the provider cancellation is queued", async (status) => {
        const sub = makeMockSubscription({ status });
        const cs = makeMockSubCheckoutSession();

        const { result, mocks, secureBroadcast } = await runDispatch(
            makeBaseEvent({ type: "subscription.activated", providerSubscriptionId: cs.providerSessionId ?? undefined }),
            { getSequence: [[cs], [sub]] }
        );

        expect(result.status).toBe("ignored");
        const writes = businessUpdateCalls(mocks.updateItemFromDb);
        expect(writes).toHaveLength(2);
        // Authorized: a later "not found" at the provider is then a failure.
        expect(writes[0]![0]).toMatchObject({
            customUpdateField: { $set: { providerSubscription: { id: cs.providerSessionId, authorizedAt: expect.any(Date) } } },
        });
        expect(writes[1]![0]).toMatchObject({
            data: {},
            customUpdateField: {
                $set: { "meta.pendingProviderCancel": { reason: "activated_after_end" } },
                $unset: { paypalCancelledAt: "" },
            },
        });
        expect(secureBroadcast).not.toHaveBeenCalled();
    });
});

// ==================== subscription.payment_completed ====================

describe("subscription.payment_completed", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it("creates invoice+transaction and moves sub to pending_activation on first payment", async () => {
        const sub = makeMockSubscription({ status: "payment_session_pending" });
        const cs = makeMockSubCheckoutSession();
        const mockInvoice = { _id: "inv-r-001", status: "paid", kind: "recurring" };
        const mockTxn = { _id: "txn-r-001", transactionId: "SALE-001", status: "paid" };

        const event = makeBaseEvent({
            type: "subscription.payment_completed",
            providerSubscriptionId: cs.providerSessionId ?? undefined,
            captureId: "SALE-001",
            amount: 29.99,
            currency: "USD",
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [
                [cs],  // checkoutSessions fast-path
                [sub], // subscription by _id
                [],    // no existing transaction (idempotency check)
            ],
            addSequence: [mockInvoice, mockTxn],
        });

        expect(result.status).toBe("processed");
        expect(result.message).toBe("Recurring payment processed");
        expect(result.transactionId).toBe("txn-r-001");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({ status: "pending_activation" }),
            })
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({ category: "subscriptions", itemId: "sub-001" })
        );
        expectWritesPinnedToTenant(mocks);
    });

    it("is idempotent — existing transaction returns existing records, no creates", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession();
        const existingTxn = { _id: "txn-r-001", transactionId: "SALE-001", invoiceId: "inv-r-001", status: "paid" };
        const existingInv = { _id: "inv-r-001", status: "paid" };

        const event = makeBaseEvent({
            type: "subscription.payment_completed",
            providerSubscriptionId: cs.providerSessionId ?? undefined,
            captureId: "SALE-001",
            amount: 29.99,
            currency: "USD",
        });

        const { result, mocks } = await runDispatch(event, {
            getSequence: [
                [cs],
                [sub],
                [existingTxn],
                [existingInv],
            ],
        });

        expect(result.status).toBe("processed");
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
    });
});

// ==================== payment.refunded ====================

describe("payment.refunded", () => {
    beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
    afterEach(() => { vi.restoreAllMocks(); });

    it("marks transaction and invoice refunded, broadcasts both", async () => {
        const transaction = {
            _id: "txn-ref-001",
            tenantId: SYSTEM_TENANT_ID,
            transactionId: "CAPTURE-REF",
            invoiceId: "inv-ref-001",
            status: "paid",
        };
        const invoice = {
            _id: "inv-ref-001",
            tenantId: SYSTEM_TENANT_ID,
            status: "paid",
        };

        const event = makeBaseEvent({
            type: "payment.refunded",
            captureId: "CAPTURE-REF",
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [
                [transaction],
                [invoice],
            ],
        });

        expect(result.status).toBe("processed");
        expect(result.message).toBe("Refund processed");
        expect(result.invoiceStatus).toBe("refunded");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn-ref-001",
                data: expect.objectContaining({ status: "refunded" }),
            })
        );
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                id: "inv-ref-001",
                data: expect.objectContaining({ status: "refunded" }),
            })
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({ category: "transactions", itemId: "txn-ref-001" })
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({ category: "invoices", itemId: "inv-ref-001" })
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expectWritesPinnedToTenant(mocks);
    });

    it("idempotent — already-refunded transaction short-circuits with no writes", async () => {
        const refundedTxn = {
            _id: "txn-ref-002",
            tenantId: SYSTEM_TENANT_ID,
            transactionId: "CAPTURE-ALREADY",
            invoiceId: "inv-ref-002",
            status: "refunded",
        };

        const event = makeBaseEvent({
            type: "payment.refunded",
            captureId: "CAPTURE-ALREADY",
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [[refundedTxn]],
        });

        expect(result.status).toBe("already_processed");
        expect(result.invoiceStatus).toBe("refunded");
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(secureBroadcast).not.toHaveBeenCalled();
    });
});

// ==================== payment.reversed ====================

describe("payment.reversed", () => {
    beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
    afterEach(() => { vi.restoreAllMocks(); });

    it("marks transaction failed WITHOUT touching invoice", async () => {
        const transaction = {
            _id: "txn-rev-001",
            tenantId: SYSTEM_TENANT_ID,
            transactionId: "CAPTURE-REV",
            invoiceId: "inv-rev-001",
            status: "paid",
        };

        const event = makeBaseEvent({
            type: "payment.reversed",
            captureId: "CAPTURE-REV",
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [[transaction]],
        });

        expect(result.status).toBe("processed");
        expect(result.message).toBe("Payment reversal recorded");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn-rev-001",
                data: expect.objectContaining({ status: "failed" }),
            })
        );

        // Invoice MUST NOT be touched
        expect(mocks.updateItemFromDb).not.toHaveBeenCalledWith(
            expect.objectContaining({ category: "invoices" })
        );

        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({ category: "transactions", itemId: "txn-rev-001" })
        );
        expect(secureBroadcast).not.toHaveBeenCalledWith(
            expect.objectContaining({ category: "invoices" })
        );
        expectWritesPinnedToTenant(mocks);
    });
});

// ==================== refunds of a tenant's own one-time payments ====================

describe("refund / reversal of a customer-tenant payment", () => {
    const CUSTOMER_TENANT = "64b000000000000000000c01";
    const INVOICE = "64b000000000000000000c02";

    beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
    afterEach(() => { vi.restoreAllMocks(); });

    function webhookEventMarks(mocks: DbMocks): unknown[] {
        return (mocks.updateItemFromDb.mock.calls as [{ category?: string; data?: { resultStatus?: unknown } }][])
            .filter(([a]) => a?.category === "webhookEvents")
            .map(([a]) => a.data?.resultStatus);
    }

    it.each([
        ["payment.refunded", "refunded"],
        ["payment.reversed", "failed"],
    ] as const)("%s resolves the owner from the stored transaction and writes only in that tenant", async (type, txStatus) => {
        const transaction = makeMockTransaction({ tenantId: CUSTOMER_TENANT, invoiceId: INVOICE });
        const event = makeBaseEvent({
            type,
            captureId: "CAPTURE-001",
            paymentReference: `${CUSTOMER_TENANT}:${INVOICE}`,
        });

        const { result, mocks } = await runDispatch(event, {
            getSequence: [[transaction], [makeMockInvoice({ _id: INVOICE, tenantId: CUSTOMER_TENANT, status: "paid" })]],
            authority: ownerAuthority(CUSTOMER_TENANT),
        });

        expect(result.status).toBe("processed");
        // Cross-tenant lookup by provider + provider payment id only.
        expect(mocks.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                data: { provider: PROVIDER_NAME, transactionId: "CAPTURE-001" },
            }),
        );
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                data: expect.objectContaining({ status: txStatus }),
                // Compare-and-set on the status read.
                filterValues: { tenantId: CUSTOMER_TENANT, status: "paid" },
            }),
        );
        expect(webhookEventMarks(mocks)).toEqual(["success"]);
    });

    it("throws instead of reporting a refund whose transaction write matched nothing", async () => {
        const transaction = makeMockTransaction({ tenantId: CUSTOMER_TENANT, invoiceId: INVOICE });
        const event = makeBaseEvent({
            type: "payment.refunded",
            captureId: "CAPTURE-001",
            paymentReference: `${CUSTOMER_TENANT}:${INVOICE}`,
        });

        await expect(
            runDispatch(event, {
                getSequence: [[transaction]],
                updateReturn: { matchedCount: 0 },
                authority: ownerAuthority(CUSTOMER_TENANT),
            }),
        ).rejects.toThrow("refund transaction update matched no document");
    });

    it("works without any payment reference (PayPal dashboard refund: no custom_id)", async () => {
        const transaction = makeMockTransaction({ tenantId: CUSTOMER_TENANT, invoiceId: INVOICE });
        const event = makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-001" });

        const { result, mocks } = await runDispatch(event, {
            getSequence: [[transaction], [makeMockInvoice({ _id: INVOICE, tenantId: CUSTOMER_TENANT, status: "paid" })]],
            authority: ownerAuthority(CUSTOMER_TENANT),
        });

        expect(result).toEqual(expect.objectContaining({ status: "processed", invoiceStatus: "refunded" }));
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "invoices", filterValues: expect.objectContaining({ tenantId: CUSTOMER_TENANT }) }),
        );
    });

    it("ignores a reference that is not ours (merchant-chosen refund custom_id)", async () => {
        const transaction = makeMockTransaction({ tenantId: CUSTOMER_TENANT, invoiceId: INVOICE });
        const event = makeBaseEvent({
            type: "payment.refunded",
            captureId: "CAPTURE-001",
            paymentReference: "RefundCustom-14_10_2024",
        });

        const { result } = await runDispatch(event, {
            getSequence: [[transaction], [makeMockInvoice({ _id: INVOICE, tenantId: CUSTOMER_TENANT, status: "paid" })]],
            authority: ownerAuthority(CUSTOMER_TENANT),
        });

        expect(result.status).toBe("processed");
    });

    it.each([
        ["a reference naming another tenant than the stored owner", "64b000000000000000000c09", CUSTOMER_TENANT],
        ["a stored owner the verifying account may not affect", CUSTOMER_TENANT, "64b000000000000000000c09"],
    ])("rejects %s: no business writes, not marked success", async (_label, refTenant, accountOwner) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const transaction = makeMockTransaction({ tenantId: CUSTOMER_TENANT, invoiceId: INVOICE });
        const event = makeBaseEvent({
            type: "payment.refunded",
            captureId: "CAPTURE-001",
            paymentReference: `${refTenant}:${INVOICE}`,
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [[transaction]],
            authority: ownerAuthority(accountOwner),
        });

        expect(result).toEqual(expect.objectContaining({ status: "error", message: expect.stringContaining("not authorized") }));
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
        expect(secureBroadcast).not.toHaveBeenCalled();
        expect(webhookEventMarks(mocks)).toEqual(["failed"]);
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining("authority mismatch"),
            expect.objectContaining({ merchantAccountId: "ma-001", accountOwnerTenantId: accountOwner }),
        );
    });

    it("rejects a provider payment id stored in two tenants as ambiguous, without writes", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const event = makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-001" });

        const { result, mocks } = await runDispatch(event, {
            getSequence: [[
                makeMockTransaction({ tenantId: CUSTOMER_TENANT }),
                makeMockTransaction({ _id: "txn-002", tenantId: "64b000000000000000000c09" }),
            ]],
            authority: ownerAuthority(CUSTOMER_TENANT),
        });

        expect(result).toEqual(expect.objectContaining({ status: "error", message: "Ambiguous transaction for refund" }));
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
    });

    it("a retry after the invoice write failed finishes the invoice (transaction already refunded)", async () => {
        const transaction = makeMockTransaction({ tenantId: CUSTOMER_TENANT, invoiceId: INVOICE, status: "refunded" });
        const event = makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-001" });

        const { result, mocks } = await runDispatch(event, {
            getSequence: [[transaction], [makeMockInvoice({ _id: INVOICE, tenantId: CUSTOMER_TENANT, status: "paid" })]],
            authority: ownerAuthority(CUSTOMER_TENANT),
        });

        expect(result).toEqual(expect.objectContaining({ status: "processed", invoiceStatus: "refunded" }));
        const writes = businessUpdateCalls(mocks.updateItemFromDb).map(([a]) => categoryOf(a));
        expect(writes).toEqual(["invoices"]);
    });

    it("a replay with transaction and invoice both refunded is already_processed with no writes", async () => {
        const transaction = makeMockTransaction({ tenantId: CUSTOMER_TENANT, invoiceId: INVOICE, status: "refunded" });
        const event = makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-001" });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [[transaction], [makeMockInvoice({ _id: INVOICE, tenantId: CUSTOMER_TENANT, status: "refunded" })]],
            authority: ownerAuthority(CUSTOMER_TENANT),
        });

        expect(result.status).toBe("already_processed");
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
        expect(secureBroadcast).not.toHaveBeenCalled();
    });

    it("throws for a not-yet-recorded transaction and releases the claim so the provider's retry reprocesses", async () => {
        const mocks = makeDbMocks();
        mocks.addItemToDb.mockResolvedValue({ _id: "wh-evt-stub" } as never);
        mocks.getDataFromDb.mockResolvedValue([] as never);
        const deleteItemFromDb = vi.fn(async () => ({}));
        const event = makeBaseEvent({
            type: "payment.refunded",
            captureId: "CAPTURE-001",
            paymentReference: `${CUSTOMER_TENANT}:${INVOICE}`,
        });

        await expect(
            dispatchWebhookEvent(
                event,
                {
                    getDataFromDb: mocks.getDataFromDb,
                    addItemToDb: mocks.addItemToDb,
                    updateItemFromDb: mocks.updateItemFromDb,
                    deleteItemFromDb,
                    secureBroadcast: vi.fn(),
                    models: MODELS,
                },
                PROVIDER_NAME,
            ),
        ).rejects.toThrow(RetryableWebhookError);

        expect(deleteItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "webhookEvents", id: "wh-evt-stub" }),
        );
        expect(webhookEventMarks(mocks)).not.toContain("success");
    });
});

// ==================== retry window for permanent misses ====================

describe("retry window for a record-not-found miss", () => {
    const NOW = new Date("2026-06-01T12:00:00Z");
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(NOW);
        vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function hoursAgo(hours: number): string {
        return new Date(NOW.getTime() - hours * 60 * 60 * 1000).toISOString();
    }
    const missEvents = (occurredAt: string): CanonicalPaymentEvent[] => [
        makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-404", occurredAt }),
        makeBaseEvent({ type: "payment.reversed", captureId: "CAPTURE-404", occurredAt }),
        makeBaseEvent({
            type: "payment.completed",
            captureId: "CAPTURE-404",
            paymentReference: `${SYSTEM_TENANT_ID}:inv-404`,
            occurredAt,
        }),
        makeBaseEvent({
            type: "payment.failed",
            captureId: "CAPTURE-404",
            paymentReference: `${SYSTEM_TENANT_ID}:inv-404`,
            occurredAt,
        }),
    ];

    it.each(missEvents(hoursAgo(7)).map((e) => [e.type, e] as const))(
        "%s older than the default 6h window: marked failed, answered (no throw), logged",
        async (_type, event) => {
            const { result, mocks } = await runDispatch(event, { getSequence: [[]] });

            expect(result.status).toBe("error");
            const marks = (mocks.updateItemFromDb.mock.calls as [{ category?: string; data?: { resultStatus?: unknown } }][])
                .filter(([a]) => a?.category === "webhookEvents")
                .map(([a]) => a.data?.resultStatus);
            expect(marks).toEqual(["failed"]);
            expect(console.error).toHaveBeenCalledWith(
                expect.stringContaining("past its retry window"),
                expect.objectContaining({ occurredAt: event.occurredAt }),
            );
        },
    );

    it.each(missEvents(hoursAgo(1)).map((e) => [e.type, e] as const))(
        "%s inside the window still throws so the provider retries",
        async (_type, event) => {
            await expect(runDispatch(event, { getSequence: [[]] })).rejects.toThrow(RetryableWebhookError);
        },
    );

    it("honours a configured window", async () => {
        const event = makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-404", occurredAt: hoursAgo(2) });

        const { result } = await runDispatch(event, { getSequence: [[]], retryWindowMs: 60 * 60 * 1000 });

        expect(result.status).toBe("error");
    });

    const CUSTOMER_TENANT = "64b000000000000000000c01";
    const INVOICE = "64b000000000000000000c02";
    const webhookEventMarks = (mocks: DbMocks): unknown[] =>
        (mocks.updateItemFromDb.mock.calls as [{ category?: string; data?: { resultStatus?: unknown } }][])
            .filter(([a]) => a?.category === "webhookEvents")
            .map(([a]) => a.data?.resultStatus);

    // A dashboard "Resend" after the window, for an event the cutoff recorded as `failed`:
    // the `failed` claim is taken over (not a duplicate) and the cutoff applies only
    // while the target is still missing, so a now-recorded target is processed.
    it("reprocesses a redelivered past-window event recorded `failed` once its target exists", async () => {
        const mocks = makeDbMocks();
        const failedClaim = { _id: "wh-1", resultStatus: "failed", processedAt: new Date(NOW.getTime() - 5 * 60 * 60 * 1000) };
        mocks.addItemToDb.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: 11000 }));
        mocks.getDataFromDb.mockImplementation(async (args: unknown) => {
            const category = categoryOf(args);
            if (category === "webhookEvents") return [failedClaim] as never;
            if (category === "transactions") return [makeMockTransaction({ tenantId: CUSTOMER_TENANT, invoiceId: INVOICE })] as never;
            if (category === "invoices") return [makeMockInvoice({ _id: INVOICE, tenantId: CUSTOMER_TENANT, status: "paid" })] as never;
            return [] as never;
        });
        mocks.updateItemFromDb.mockResolvedValue({ matchedCount: 1 } as never);
        const event = makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-001", occurredAt: hoursAgo(30) });

        const result = await dispatchWebhookEvent(
            event,
            {
                getDataFromDb: mocks.getDataFromDb,
                addItemToDb: mocks.addItemToDb,
                updateItemFromDb: mocks.updateItemFromDb,
                secureBroadcast: vi.fn(),
                models: MODELS,
                authority: ownerAuthority(CUSTOMER_TENANT),
            },
            PROVIDER_NAME,
        );

        expect(result).toEqual(expect.objectContaining({ status: "processed", invoiceStatus: "refunded" }));
        expect(webhookEventMarks(mocks)).toEqual(["processing", "success"]);
        expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining("past its retry window"), expect.anything());
    });

    it("a redelivered past-window event whose target is still missing stays `failed` (200, no retry loop)", async () => {
        const mocks = makeDbMocks();
        const failedClaim = { _id: "wh-1", resultStatus: "failed", processedAt: new Date(NOW.getTime() - 5 * 60 * 60 * 1000) };
        mocks.addItemToDb.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: 11000 }));
        mocks.getDataFromDb.mockImplementation(async (args: unknown) =>
            (categoryOf(args) === "webhookEvents" ? [failedClaim] : []) as never
        );
        mocks.updateItemFromDb.mockResolvedValue({ matchedCount: 1 } as never);
        const event = makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-404", occurredAt: hoursAgo(30) });

        const result = await dispatchWebhookEvent(
            event,
            { getDataFromDb: mocks.getDataFromDb, addItemToDb: mocks.addItemToDb, updateItemFromDb: mocks.updateItemFromDb, secureBroadcast: vi.fn(), models: MODELS },
            PROVIDER_NAME,
        );

        expect(result.status).toBe("error");
        expect(webhookEventMarks(mocks)).toEqual(["processing", "failed"]);
    });

    it("keeps retrying when the provider gave no event time", async () => {
        const event = makeBaseEvent({ type: "payment.refunded", captureId: "CAPTURE-404" });

        await expect(runDispatch(event, { getSequence: [[]] })).rejects.toThrow(RetryableWebhookError);
    });
});

// ==================== ignored ====================

describe("ignored event type", () => {
    it("returns ignored with no DB writes", async () => {
        const event = makeBaseEvent({ type: "ignored" });

        const { result, mocks, secureBroadcast } = await runDispatch(event);

        expect(result.status).toBe("ignored");
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expect(businessUpdateCalls(mocks.updateItemFromDb)).toHaveLength(0);
        expect(mocks.getDataFromDb).not.toHaveBeenCalled();
        expect(secureBroadcast).not.toHaveBeenCalled();
    });
});

// ==================== subscription.cancelled ====================

describe("subscription.cancelled", () => {
    beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
    afterEach(() => { vi.restoreAllMocks(); });

    it("sets cancelAt to currentPeriodEnd, keeps status active", async () => {
        const periodEnd = new Date("2026-05-11T00:00:00Z");
        const sub = makeMockSubscription({ status: "active", cancelAt: null, currentPeriodEnd: periodEnd });
        const cs = makeMockSubCheckoutSession();

        const event = makeBaseEvent({
            type: "subscription.cancelled",
            providerSubscriptionId: cs.providerSessionId ?? undefined,
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [[cs], [sub]],
        });

        expect(result.status).toBe("processed");
        expect(result.message).toBe("Subscription will remain active until end of billing period");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({ cancelAt: periodEnd }),
            })
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({ category: "subscriptions", itemId: "sub-001" })
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expectWritesPinnedToTenant(mocks);
    });
});

describe("subscription.cancelled for a plan that already ends (scheduled downgrade)", () => {
    beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
    afterEach(() => { vi.restoreAllMocks(); });
    const cancelled = (row: Parameters<typeof makeMockSubscription>[0]) => {
        const cs = makeMockSubCheckoutSession();
        const event = makeBaseEvent({ type: "subscription.cancelled", providerSubscriptionId: cs.providerSessionId ?? undefined });
        return runDispatch(event, { getSequence: [[cs], [makeMockSubscription({ status: "active", ...row })]] });
    };
    const written = (mocks: Awaited<ReturnType<typeof cancelled>>["mocks"]) =>
        (mocks.updateItemFromDb.mock.calls as [WriteArgs & { data?: Record<string, unknown> }][]).filter(([call]) => call.category === "subscriptions").map(([call]) => call.data).filter((data) => data && Object.keys(data).length > 0);

    it("remembers that the provider no longer bills it, and keeps its end date", async () => {
        const { mocks } = await cancelled({ cancelAt: new Date("2026-05-11") });
        expect(written(mocks)).toEqual([{ paypalCancelledAt: expect.any(Date) }]);
        // A cancelled downgrade that clears the end date meanwhile makes the write miss; the event is retried.
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ filterValues: expect.objectContaining({ cancelAt: new Date("2026-05-11") }) })
        );
    });

    it("a repeated event writes nothing more", async () => {
        const { mocks } = await cancelled({ cancelAt: new Date("2026-05-11"), paypalCancelledAt: new Date("2026-05-01") });
        expect(written(mocks)).toEqual([]);
    });
});

// ==================== subscription.expired ====================

describe("subscription.expired", () => {
    beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
    afterEach(() => { vi.restoreAllMocks(); });

    it("sets status to expired with cancelAt=now", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession();

        const event = makeBaseEvent({
            type: "subscription.expired",
            providerSubscriptionId: cs.providerSessionId ?? undefined,
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [[cs], [sub]],
        });

        expect(result.status).toBe("processed");
        expect(result.message).toBe("Subscription expired");

        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-001",
                data: expect.objectContaining({ status: "expired", cancelAt: expect.any(Date) }),
            })
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({ category: "subscriptions", itemId: "sub-001" })
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expectWritesPinnedToTenant(mocks);
    });
});

// ==================== subscription.suspended ====================

describe("subscription.suspended", () => {
    beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
    afterEach(() => { vi.restoreAllMocks(); });

    it("sets status to suspended and broadcasts", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession();

        const event = makeBaseEvent({
            type: "subscription.suspended",
            providerSubscriptionId: cs.providerSessionId ?? undefined,
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [[cs], [sub]],
        });

        expect(result.status).toBe("processed");
        expect(result.message).toBe("Subscription suspended");
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                customUpdateField: { $set: expect.objectContaining({ status: "suspended" }) },
            })
        );
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({ category: "subscriptions", itemId: "sub-001" })
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expectWritesPinnedToTenant(mocks);
    });
});

// ==================== subscription.payment_failed ====================

describe("subscription.payment_failed", () => {
    beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
    afterEach(() => { vi.restoreAllMocks(); });

    it("maps to suspended status with payment-failed message (via providerSubscriptionId path)", async () => {
        const sub = makeMockSubscription({ status: "active" });
        const cs = makeMockSubCheckoutSession();

        const event = makeBaseEvent({
            type: "subscription.payment_failed",
            providerSubscriptionId: cs.providerSessionId ?? undefined,
        });

        const { result, mocks } = await runDispatch(event, {
            getSequence: [[cs], [sub]],
        });

        expect(result.status).toBe("processed");
        expect(result.message).toContain("payment failed");
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                customUpdateField: { $set: expect.objectContaining({ status: "suspended" }) },
            })
        );
        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
    });

    it("maps to suspended via subscriptionId direct lookup (MP recurring path — no providerSubscriptionId)", async () => {
        // MercadoPago subscription_authorized_payment with rejected status:
        // parseAuthorizedPaymentEvent returns subscription.payment_failed with
        // subscriptionId but no providerSubscriptionId.
        // dispatchSubscriptionSuspended must resolve the sub by _id directly.
        const sub = makeMockSubscription({ status: "active", _id: "sub-mp-001", parent_id: "tenant-mp-001" });

        const event = makeBaseEvent({
            type: "subscription.payment_failed",
            subscriptionId: "sub-mp-001",
            // deliberately no providerSubscriptionId
        });

        const { result, mocks, secureBroadcast } = await runDispatch(event, {
            getSequence: [[sub]], // getDataFromDb returns the subscription by _id
        });

        expect(result.status).toBe("processed");
        expect(result.message).toContain("payment failed");

        // Must update the subscription status to suspended
        expect(mocks.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                id: "sub-mp-001",
                customUpdateField: { $set: expect.objectContaining({ status: "suspended" }) },
            })
        );

        // Must broadcast the status change
        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({ category: "subscriptions", itemId: "sub-mp-001" })
        );

        expect(businessAddCalls(mocks.addItemToDb)).toHaveLength(0);
        expectWritesPinnedToTenant(mocks);
    });

    it("throws when subscriptionId not found (MP path — webhook-before-session race)", async () => {
        const event = makeBaseEvent({
            type: "subscription.payment_failed",
            subscriptionId: "sub-not-found",
            // no providerSubscriptionId
        });

        const mocks = makeDbMocks();
        mocks.addItemToDb.mockImplementation(async (args: unknown) => {
            if (categoryOf(args) === "webhookEvents") return { _id: "wh-evt-stub" } as never;
            return undefined as never;
        });
        mocks.getDataFromDb.mockResolvedValueOnce([] as never);
        const deps: WebhookDispatchDeps = {
            getDataFromDb: mocks.getDataFromDb,
            addItemToDb: mocks.addItemToDb,
            updateItemFromDb: mocks.updateItemFromDb,
            secureBroadcast: vi.fn(),
            models: MODELS,
        };

        await expect(
            dispatchWebhookEvent(event, deps, PROVIDER_NAME)
        ).rejects.toThrow(/Subscription not found.*payment_failed/);
    });
});
