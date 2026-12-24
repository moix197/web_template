import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import type { SubscriptionDoc, UpdateItemFromDb } from "../documents";
import {
    mockAddItemToDb,
    mockGetDataFromDb,
    type AddItemToDbMock,
    type GetDataFromDbMock,
} from "./fakeDb";
import {
    parsePaymentReference,
    determineInvoiceStatus,
    processPaymentWebhook,
    createRecurringInvoiceAndTransaction,
} from "../helpers/webhook";

// ==================== parsePaymentReference (pure) ====================

describe("parsePaymentReference", () => {
    it("parses valid reference into tenantId and invoiceId", () => {
        const result = parsePaymentReference({
            referenceString: "tenant123:invoice456",
            provider: "paypal",
        });
        expect(result).toEqual({
            tenantId: "tenant123",
            invoiceId: "invoice456",
        });
    });

    it("returns null for string without colon", () => {
        const result = parsePaymentReference({
            referenceString: "nocolon",
            provider: "paypal",
        });
        expect(result).toBeNull();
    });

    it("returns null for empty string", () => {
        const result = parsePaymentReference({
            referenceString: "",
            provider: "paypal",
        });
        expect(result).toBeNull();
    });

    it("returns null for null/undefined input", () => {
        const result = parsePaymentReference({
            referenceString: null,
            provider: "paypal",
        });
        expect(result).toBeNull();
    });

    it("returns null when colon produces empty parts", () => {
        const result = parsePaymentReference({
            referenceString: ":",
            provider: "paypal",
        });
        expect(result).toBeNull();
    });

    it("splits only on first colon", () => {
        const result = parsePaymentReference({
            referenceString: "a:b:c",
            provider: "paypal",
        });
        expect(result).toEqual({ tenantId: "a", invoiceId: "b" });
    });
});

// ==================== determineInvoiceStatus (mock getDataFromDb) ====================

describe("determineInvoiceStatus", () => {
    let getDataFromDbMock: GetDataFromDbMock;

    beforeEach(() => {
        getDataFromDbMock = mockGetDataFromDb();
    });

    it("returns 'paid' when transaction status is paid", async () => {
        const result = await determineInvoiceStatus({
            transactionStatus: "paid",
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: getDataFromDbMock,
        });
        expect(result).toBe("paid");
        expect(getDataFromDbMock).not.toHaveBeenCalled();
    });

    it("returns 'void' when failed and no other paid/pending transactions", async () => {
        getDataFromDbMock.mockResolvedValue([]);

        const result = await determineInvoiceStatus({
            transactionStatus: "failed",
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: getDataFromDbMock,
        });
        expect(result).toBe("void");
        expect(getDataFromDbMock).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                data: expect.objectContaining({
                    tenantId: "t1",
                    invoiceId: "inv1",
                    status: { $in: ["paid", "pending"] },
                }),
            })
        );
    });

    it("returns 'pending' when failed but other paid/pending transactions exist", async () => {
        getDataFromDbMock.mockResolvedValue([{ status: "pending" }]);

        const result = await determineInvoiceStatus({
            transactionStatus: "failed",
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: getDataFromDbMock,
        });
        expect(result).toBe("pending");
    });

    it("returns 'pending' for pending transaction status", async () => {
        const result = await determineInvoiceStatus({
            transactionStatus: "pending",
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: getDataFromDbMock,
        });
        expect(result).toBe("pending");
        expect(getDataFromDbMock).not.toHaveBeenCalled();
    });

    it("returns 'pending' for any unknown status", async () => {
        const result = await determineInvoiceStatus({
            transactionStatus: "refunded",
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: getDataFromDbMock,
        });
        expect(result).toBe("pending");
    });
});

// ==================== processPaymentWebhook (mock all deps) ====================

describe("processPaymentWebhook", () => {
    let mockDeps: {
        getDataFromDb: GetDataFromDbMock;
        addItemToDb: AddItemToDbMock;
        updateItemFromDb: Mock<UpdateItemFromDb>;
    };

    const baseParams = {
        tenantId: "t1",
        invoiceId: "inv1",
        captureId: "cap1",
        amount: 50,
        currency: "USD",
        status: "paid" as const,
        provider: "paypal" as const,
        payerCustomerId: "cust1",
        payerEmail: "test@test.com",
        meta: { raw: "data" },
        models: {},
    };

    const fakeInvoice = {
        _id: "inv1",
        tenantId: "t1",
        status: "pending",
        amountDue: 50,
        currency: "USD",
        transactions: [],
    };

    const fakeTransaction = {
        _id: "txn1",
    };

    beforeEach(() => {
        mockDeps = {
            getDataFromDb: mockGetDataFromDb(),
            addItemToDb: mockAddItemToDb(),
            updateItemFromDb: vi.fn<UpdateItemFromDb>(),
        };
    });

    it("creates new transaction when none exists", async () => {
        // 1st call: fetch invoice → found
        // 2nd call: check existing transactions → none
        // 3rd call: determineInvoiceStatus (paid → no DB call needed)
        // 4th call: fetch checkoutSessions for paid status
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice]) // invoice lookup
            .mockResolvedValueOnce([]) // no existing transactions
            .mockResolvedValueOnce([]); // no checkout sessions

        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        const result = await processPaymentWebhook(baseParams, mockDeps);

        expect(result.isNewTransaction).toBe(true);
        expect(mockDeps.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                data: expect.objectContaining({
                    tenantId: "t1",
                    transactionId: "cap1",
                    amount: 50,
                    currency: "USD",
                    invoiceId: "inv1",
                    provider: "paypal",
                    payerCustomerId: "cust1",
                    payerEmail: "test@test.com",
                }),
            })
        );
    });

    it("updates invoice with paid status and new transaction ID", async () => {
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([]);

        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        await processPaymentWebhook(baseParams, mockDeps);

        // Transaction linked atomically ($addToSet), tenant-scoped
        expect(mockDeps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                id: "inv1",
                filterValues: { tenantId: "t1" },
                customUpdateField: { $addToSet: { transactions: "txn1" } },
            })
        );
        // Status written as compare-and-set: only from states that may reach paid
        expect(mockDeps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                id: "inv1",
                data: { status: "paid" },
                filterValues: {
                    tenantId: "t1",
                    status: { $in: expect.not.arrayContaining(["refunded"]) },
                },
            })
        );
    });

    // ---- M8 regression: amount / currency sufficiency ----

    const invoiceStatusWrites = () =>
        mockDeps.updateItemFromDb.mock.calls.filter(
            ([query]) => query.category === "invoices" && query.data?.status
        );

    it("does NOT mark the invoice paid when the captured amount is short", async () => {
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([]);
        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        const result = await processPaymentWebhook(
            { ...baseParams, amount: 49.99 },
            mockDeps
        );

        expect(result.invoiceStatus).toBe("pending");
        expect(result.paymentSufficient).toBe(false);
        expect(invoiceStatusWrites()).toHaveLength(0);
        expect(errSpy).toHaveBeenCalledWith(
            expect.stringContaining("does not cover invoice"),
            expect.objectContaining({ reason: "amount_short" })
        );
        errSpy.mockRestore();
    });

    it("does NOT mark the invoice paid on a currency mismatch", async () => {
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([]);
        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        const result = await processPaymentWebhook(
            { ...baseParams, amount: 5000, currency: "ARS" },
            mockDeps
        );

        expect(result.invoiceStatus).toBe("pending");
        expect(invoiceStatusWrites()).toHaveLength(0);
        errSpy.mockRestore();
    });

    // ---- M9 regression: paid is sticky ----

    it("never flips a paid invoice back to pending on a later event", async () => {
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([{ ...fakeInvoice, status: "paid" }])
            .mockResolvedValueOnce([]);
        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        const result = await processPaymentWebhook(
            { ...baseParams, captureId: "cap2", status: "pending" },
            mockDeps
        );

        expect(result.invoiceStatus).toBe("paid");
        expect(invoiceStatusWrites()).toHaveLength(0);
    });

    it("never voids a paid invoice on a later failed capture", async () => {
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([{ ...fakeInvoice, status: "paid" }])
            .mockResolvedValueOnce([]) // no existing transaction
            .mockResolvedValueOnce([]); // determineInvoiceStatus: no other txns
        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        const result = await processPaymentWebhook(
            { ...baseParams, captureId: "cap2", status: "failed" },
            mockDeps
        );

        expect(result.invoiceStatus).toBe("paid");
        expect(invoiceStatusWrites()).toHaveLength(0);
    });

    // ---- M11: idempotent transaction creation under a race ----

    it("reuses the existing transaction when a concurrent insert wins the unique index", async () => {
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([]) // not there yet
            .mockResolvedValueOnce([{ _id: "txn-race" }]) // re-read after 11000
            .mockResolvedValueOnce([]); // checkout sessions
        mockDeps.addItemToDb.mockRejectedValue(Object.assign(new Error("dup"), { code: 11000 }));

        const result = await processPaymentWebhook(baseParams, mockDeps);

        expect(result.isNewTransaction).toBe(false);
        expect(result.transaction._id).toBe("txn-race");
        expect(mockDeps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: { $addToSet: { transactions: "txn-race" } },
            })
        );
    });

    it("rethrows non-duplicate insert errors without touching the invoice", async () => {
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([]);
        mockDeps.addItemToDb.mockRejectedValue(new Error("db down"));

        await expect(processPaymentWebhook(baseParams, mockDeps)).rejects.toThrow("db down");
        expect(mockDeps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it.each([
        ["refunded", "paid"],
        ["refunded", "pending"],
        ["paid", "pending"],
        ["paid", "failed"],
    ] as const)("a late event does not turn a %s transaction back to %s", async (stored, late) => {
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([{ ...fakeInvoice, status: stored }])
            .mockResolvedValueOnce([{ _id: "txn1", status: stored }])
            .mockResolvedValue([]);
        mockDeps.updateItemFromDb.mockResolvedValue({ matchedCount: 1 });

        await processPaymentWebhook({ ...baseParams, status: late }, mockDeps);

        expect(mockDeps.updateItemFromDb).not.toHaveBeenCalledWith(expect.objectContaining({ category: "transactions" }));
    });

    it("does not create duplicate when transaction already exists", async () => {
        const existingTxn = { _id: "txn1", status: "pending" };

        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([existingTxn]) // existing transaction found
            .mockResolvedValueOnce([]); // checkout sessions

        const result = await processPaymentWebhook(baseParams, mockDeps);

        expect(result.isNewTransaction).toBe(false);
        expect(mockDeps.addItemToDb).not.toHaveBeenCalled();
        expect(mockDeps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "transactions",
                id: "txn1",
                data: expect.objectContaining({
                    status: "paid",
                    amount: 50,
                }),
            })
        );
    });

    it("throws when invoice not found", async () => {
        mockDeps.getDataFromDb.mockResolvedValueOnce([]);

        await expect(
            processPaymentWebhook(baseParams, mockDeps)
        ).rejects.toThrow("Invoice not found");

        expect(mockDeps.addItemToDb).not.toHaveBeenCalled();
        expect(mockDeps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("updates checkout session to approved when paid", async () => {
        const fakeCheckoutSession = { _id: "cs1", status: "pending" };

        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([fakeCheckoutSession]); // pending checkout session

        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        await processPaymentWebhook(baseParams, mockDeps);

        expect(mockDeps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "checkoutSessions",
                id: "cs1",
                data: { status: "approved" },
                filterValues: { tenantId: "t1", status: "pending" },
            })
        );
    });

    it("does NOT approve the checkout session when the capture is short", async () => {
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ _id: "cs1", status: "pending" }]);
        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        await processPaymentWebhook({ ...baseParams, amount: 1 }, mockDeps);

        const sessionWrites = mockDeps.updateItemFromDb.mock.calls.filter(
            ([query]) => query.category === "checkoutSessions"
        );
        expect(sessionWrites).toHaveLength(0);
        errSpy.mockRestore();
    });

    it("does not touch checkout sessions when status is not paid", async () => {
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([]); // no existing transactions

        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        await processPaymentWebhook(
            { ...baseParams, status: "pending" },
            mockDeps
        );

        // getDataFromDb should be called for invoices and transactions only, not checkoutSessions
        const checkoutSessionCalls = mockDeps.getDataFromDb.mock.calls.filter(
            ([query]) => query?.data?.targetModel === "Invoice"
        );
        expect(checkoutSessionCalls).toHaveLength(0);
    });
});

// ==================== createRecurringInvoiceAndTransaction: retry convergence ====================

describe("createRecurringInvoiceAndTransaction — a redelivery finishes a partial attempt", () => {
    const TENANT = "64b000000000000000000001";
    const PERIOD_START = new Date("2026-06-01T00:00:00Z");
    const PERIOD_END = new Date("2026-07-01T00:00:00Z");

    function makeSubscription(overrides: Partial<SubscriptionDoc> = {}): SubscriptionDoc {
        return {
            _id: "64b0000000000000000000b1",
            tenantId: TENANT,
            parentModel: "Tenant",
            parent_id: "64b0000000000000000000aa",
            status: "active",
            price: 100,
            currency: "ARS",
            interval: "month",
            currentPeriodEnd: new Date("2026-06-01T00:00:00Z"),
            ...overrides,
        };
    }
    const existingTxn = { _id: "64b0000000000000000000d1", tenantId: TENANT, transactionId: "SALE-1", invoiceId: "64b0000000000000000000c1" };
    function makeInvoice(overrides: Record<string, unknown> = {}) {
        return {
            _id: "64b0000000000000000000c1",
            tenantId: TENANT,
            status: "paid",
            transactions: [] as unknown[],
            periodStart: PERIOD_START,
            periodEnd: PERIOD_END,
            ...overrides,
        };
    }

    async function redeliver(subscription: SubscriptionDoc, invoice: ReturnType<typeof makeInvoice>) {
        const getDataFromDb = mockGetDataFromDb().mockResolvedValueOnce([existingTxn]).mockResolvedValueOnce([invoice]);
        const addItemToDb = mockAddItemToDb();
        const updateItemFromDb = vi.fn<UpdateItemFromDb>().mockResolvedValue({ matchedCount: 1 });
        await createRecurringInvoiceAndTransaction(
            { subscription, saleId: "SALE-1", amount: 100, currency: "ARS", tenantId: TENANT, provider: "mercadopago", meta: {}, models: {} },
            { getDataFromDb, addItemToDb, updateItemFromDb },
        );
        return { addItemToDb, updateItemFromDb };
    }

    it("links the transaction and advances the period when the first attempt died after creating the transaction", async () => {
        const { addItemToDb, updateItemFromDb } = await redeliver(makeSubscription(), makeInvoice());

        expect(addItemToDb).not.toHaveBeenCalled();
        expect(updateItemFromDb).toHaveBeenCalledWith(expect.objectContaining({
            category: "invoices",
            customUpdateField: { $addToSet: { transactions: existingTxn._id } },
            filterValues: { tenantId: TENANT },
        }));
        expect(updateItemFromDb).toHaveBeenCalledWith(expect.objectContaining({
            category: "subscriptions",
            data: expect.objectContaining({ currentPeriodStart: PERIOD_START, currentPeriodEnd: PERIOD_END }),
            filterValues: { tenantId: TENANT },
        }));
    });

    it("advances only the period when the link landed but the renewal did not", async () => {
        const { updateItemFromDb } = await redeliver(makeSubscription(), makeInvoice({ transactions: [existingTxn._id] }));

        expect(updateItemFromDb.mock.calls.map(([a]) => a.category)).toEqual(["subscriptions"]);
    });

    it("writes nothing when every step already landed (true replay)", async () => {
        const { updateItemFromDb } = await redeliver(
            makeSubscription({ currentPeriodEnd: PERIOD_END }),
            makeInvoice({ transactions: [existingTxn._id] }),
        );

        expect(updateItemFromDb).not.toHaveBeenCalled();
    });

    it("never advances the period for an uncovered (pending) charge", async () => {
        const { updateItemFromDb } = await redeliver(makeSubscription(), makeInvoice({ status: "pending", transactions: [existingTxn._id] }));

        expect(updateItemFromDb).not.toHaveBeenCalled();
    });

    it("never moves the period backwards when a later renewal already advanced it", async () => {
        const { updateItemFromDb } = await redeliver(
            makeSubscription({ currentPeriodEnd: new Date("2026-08-01T00:00:00Z") }),
            makeInvoice({ transactions: [existingTxn._id] }),
        );

        expect(updateItemFromDb).not.toHaveBeenCalled();
    });
});

// ==================== createRecurringInvoiceAndTransaction: no second invoice ====================

describe("createRecurringInvoiceAndTransaction — attempt died between invoice and transaction", () => {
    const TENANT = "64b000000000000000000001";
    const subscription: SubscriptionDoc = {
        _id: "64b0000000000000000000b1",
        tenantId: TENANT,
        parentModel: "Tenant",
        parent_id: "64b0000000000000000000aa",
        status: "active",
        price: 100,
        currency: "ARS",
        interval: "month",
        currentPeriodEnd: new Date("2026-06-01T00:00:00Z"),
    };
    const params = { subscription, saleId: "SALE-2", amount: 100, currency: "ARS", tenantId: TENANT, provider: "mercadopago" as const, meta: {}, models: {} };

    it("stamps the sale id on a new invoice", async () => {
        const getDataFromDb = mockGetDataFromDb().mockResolvedValue([]);
        const addItemToDb = mockAddItemToDb()
            .mockResolvedValueOnce({ _id: "64b0000000000000000000c2" })
            .mockResolvedValueOnce({ _id: "64b0000000000000000000d2" });
        const updateItemFromDb = vi.fn<UpdateItemFromDb>().mockResolvedValue({ matchedCount: 1 });

        await createRecurringInvoiceAndTransaction(params, { getDataFromDb, addItemToDb, updateItemFromDb });

        expect(addItemToDb).toHaveBeenCalledWith(expect.objectContaining({
            category: "invoices",
            data: expect.objectContaining({ meta: { saleId: "SALE-2", chargeKind: "full" } }),
        }));
    });

    it("reuses the orphan invoice of the same sale instead of inserting a second one", async () => {
        const orphan = {
            _id: "64b0000000000000000000c2",
            tenantId: TENANT,
            status: "paid",
            transactions: [] as unknown[],
            periodStart: new Date("2026-06-01T00:00:00Z"),
            periodEnd: new Date("2026-07-01T00:00:00Z"),
            meta: { saleId: "SALE-2" },
        };
        const getDataFromDb = mockGetDataFromDb()
            .mockResolvedValueOnce([]) // no transaction for the sale yet
            .mockResolvedValueOnce([orphan]); // invoice from the dead attempt
        const addItemToDb = mockAddItemToDb().mockResolvedValueOnce({ _id: "64b0000000000000000000d2" });
        const updateItemFromDb = vi.fn<UpdateItemFromDb>().mockResolvedValue({ matchedCount: 1 });

        const result = await createRecurringInvoiceAndTransaction(params, { getDataFromDb, addItemToDb, updateItemFromDb });

        expect(getDataFromDb).toHaveBeenLastCalledWith(expect.objectContaining({
            category: "invoices",
            data: expect.objectContaining({ tenantId: TENANT, "meta.saleId": "SALE-2" }),
        }));
        expect(addItemToDb.mock.calls.map(([a]) => a.category)).toEqual(["transactions"]);
        expect(result.invoice).toBe(orphan);
        expect(updateItemFromDb).toHaveBeenCalledWith(expect.objectContaining({
            category: "subscriptions",
            data: expect.objectContaining({ currentPeriodEnd: orphan.periodEnd }),
        }));
    });
});
