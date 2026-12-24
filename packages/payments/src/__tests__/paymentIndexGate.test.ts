/**
 * Payment unique-index gate: payment writes wait for the Transaction /
 * WebhookEvent unique indexes, are refused while the build fails, and recover
 * (no restart) once the duplicates are gone. Registries without those models
 * (unrelated callers, unit-test doubles) are never blocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    ensurePaymentIndexes,
    getPaymentIndexStatus,
    PaymentIndexesUnavailableError,
} from "../helpers/paymentIndexGate";
import { createRecurringInvoiceAndTransaction, processPaymentWebhook } from "../helpers/webhook";
import { dispatchWebhookEvent } from "../helpers/webhookDispatcher";
import type { ModelRegistry, SubscriptionDoc } from "../documents";

const TENANT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const DUPLICATE_KEY = Object.assign(new Error("E11000 duplicate key error"), { code: 11000, codeName: "DuplicateKey" });

function makeIndexModel() {
    return { modelName: "Transaction", createIndexes: vi.fn<() => Promise<unknown>>(async () => undefined) };
}

// Test doubles carry only the surface the gate reads.
function asRegistry(models: Record<string, object>): ModelRegistry {
    return models as unknown as ModelRegistry;
}

function makeRegistry() {
    const transactions = makeIndexModel();
    const webhookEvents = makeIndexModel();
    return { transactions, webhookEvents, models: asRegistry({ transactions, webhookEvents }) };
}

function makeWriteDeps() {
    return {
        getDataFromDb: vi.fn(async (): Promise<never[]> => []),
        addItemToDb: vi.fn(),
        updateItemFromDb: vi.fn(),
    };
}

function captureParams(models: ModelRegistry) {
    return {
        tenantId: TENANT_ID,
        invoiceId: "bbbbbbbbbbbbbbbbbbbbbbbb",
        captureId: "CAPTURE-1",
        amount: 10,
        currency: "USD",
        status: "paid" as const,
        provider: "paypal" as const,
        payerCustomerId: "cccccccccccccccccccccccc",
        payerEmail: "payer@test.com",
        meta: {},
        models,
    };
}

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("ensurePaymentIndexes", () => {
    it("builds each payment index once per process (memoised on success)", async () => {
        const { transactions, webhookEvents, models } = makeRegistry();

        await ensurePaymentIndexes(models);
        await ensurePaymentIndexes(models);

        expect(transactions.createIndexes).toHaveBeenCalledTimes(1);
        expect(webhookEvents.createIndexes).toHaveBeenCalledTimes(1);
        expect(getPaymentIndexStatus(models)).toEqual({ status: "ready" });
    });

    it("concurrent callers share one in-flight build", async () => {
        const { transactions, models } = makeRegistry();
        let release: (value: unknown) => void = () => {};
        transactions.createIndexes.mockReturnValue(new Promise((resolve) => { release = resolve; }));

        const both = Promise.all([ensurePaymentIndexes(models), ensurePaymentIndexes(models)]);
        expect(getPaymentIndexStatus(models)).toEqual({ status: "pending" });
        release(undefined);
        await both;

        expect(transactions.createIndexes).toHaveBeenCalledTimes(1);
    });

    it("a registry without the payment models (unrelated callers) is never blocked", async () => {
        const models = asRegistry({ tenants: {} });

        await expect(ensurePaymentIndexes(models)).resolves.toBeUndefined();
        expect(getPaymentIndexStatus(models)).toEqual({ status: "ready" });
    });

    it("a failed build is logged, refused, then retried after the backoff and recovers once duplicates are removed", async () => {
        vi.useFakeTimers();
        const { transactions, models } = makeRegistry();
        transactions.createIndexes.mockRejectedValueOnce(DUPLICATE_KEY);

        await expect(ensurePaymentIndexes(models)).rejects.toBeInstanceOf(PaymentIndexesUnavailableError);
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining("Payment unique index build failed"),
            expect.objectContaining({ errorCode: "DuplicateKey" }),
        );
        expect(getPaymentIndexStatus(models)).toEqual({ status: "failed", failedAttempts: 1, errorCode: "DuplicateKey" });

        // Inside the backoff window: refused without touching the DB, carrying the last build error.
        const refused = await ensurePaymentIndexes(models).catch((error: unknown) => error);
        expect(refused).toBeInstanceOf(PaymentIndexesUnavailableError);
        expect((refused as Error).cause).toBe(DUPLICATE_KEY);
        expect(transactions.createIndexes).toHaveBeenCalledTimes(1);

        // Duplicates removed (createIndexes now succeeds); the next attempt after the window recovers.
        vi.advanceTimersByTime(1000);
        await ensurePaymentIndexes(models);
        expect(transactions.createIndexes).toHaveBeenCalledTimes(2);
        expect(getPaymentIndexStatus(models)).toEqual({ status: "ready" });
    });
});

describe("payment write paths", () => {
    it("a capture waits for the index build before inserting the transaction", async () => {
        const { transactions, models } = makeRegistry();
        let release: (value: unknown) => void = () => {};
        transactions.createIndexes.mockReturnValue(new Promise((resolve) => { release = resolve; }));
        const deps = makeWriteDeps();
        deps.getDataFromDb.mockResolvedValueOnce([{ _id: "bbbbbbbbbbbbbbbbbbbbbbbb", amountDue: 10, currency: "USD" }] as never[]);
        deps.addItemToDb.mockRejectedValue(new Error("stop after the insert attempt"));

        const run = processPaymentWebhook(captureParams(models), deps);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(transactions.createIndexes).toHaveBeenCalledTimes(1);
        expect(deps.addItemToDb).not.toHaveBeenCalled();

        release(undefined);
        await expect(run).rejects.toThrow("stop after the insert attempt");
        expect(deps.addItemToDb).toHaveBeenCalledWith(expect.objectContaining({ category: "transactions" }));
    });

    it("a capture is refused with no transaction write while the index build fails", async () => {
        const { transactions, models } = makeRegistry();
        transactions.createIndexes.mockRejectedValue(DUPLICATE_KEY);
        const deps = makeWriteDeps();
        deps.getDataFromDb.mockResolvedValueOnce([{ _id: "bbbbbbbbbbbbbbbbbbbbbbbb", amountDue: 10, currency: "USD" }] as never[]);

        await expect(processPaymentWebhook(captureParams(models), deps)).rejects.toBeInstanceOf(PaymentIndexesUnavailableError);
        expect(deps.addItemToDb).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("a recurring charge is refused with no invoice or transaction write while the index build fails", async () => {
        const { transactions, models } = makeRegistry();
        transactions.createIndexes.mockRejectedValue(DUPLICATE_KEY);
        const deps = makeWriteDeps();
        const subscription = { _id: "dddddddddddddddddddddddd", tenantId: TENANT_ID, status: "active" } as unknown as SubscriptionDoc;

        await expect(createRecurringInvoiceAndTransaction(
            { subscription, saleId: "SALE-1", amount: 10, currency: "USD", tenantId: TENANT_ID, provider: "paypal", meta: {}, models },
            deps,
        )).rejects.toBeInstanceOf(PaymentIndexesUnavailableError);
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
        expect(deps.addItemToDb).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("a webhook is refused before its WebhookEvent dedupe claim while the index build fails", async () => {
        const { webhookEvents, models } = makeRegistry();
        webhookEvents.createIndexes.mockRejectedValue(DUPLICATE_KEY);
        const deps = { ...makeWriteDeps(), secureBroadcast: vi.fn(), models };
        const event = { type: "ignored" as const, tenantId: TENANT_ID, providerEventId: "evt-1", raw: {} };

        await expect(dispatchWebhookEvent(event, { ...deps, authority: {
            provider: "paypal",
            merchantAccountId: "ma-1",
            ownerTenantId: TENANT_ID,
            canAffectTenant: async () => true,
        } }, "paypal")).rejects.toBeInstanceOf(PaymentIndexesUnavailableError);
        expect(deps.addItemToDb).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });
});
