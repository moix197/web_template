import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    parsePaymentReference,
    determineInvoiceStatus,
    processPaymentWebhook,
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
            referenceString: null as any,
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
    let mockGetDataFromDb: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        mockGetDataFromDb = vi.fn();
    });

    it("returns 'paid' when transaction status is paid", async () => {
        const result = await determineInvoiceStatus({
            transactionStatus: "paid",
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: mockGetDataFromDb,
        });
        expect(result).toBe("paid");
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("returns 'void' when failed and no other paid/pending transactions", async () => {
        mockGetDataFromDb.mockResolvedValue([]);

        const result = await determineInvoiceStatus({
            transactionStatus: "failed",
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: mockGetDataFromDb,
        });
        expect(result).toBe("void");
        expect(mockGetDataFromDb).toHaveBeenCalledWith(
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
        mockGetDataFromDb.mockResolvedValue([{ status: "pending" }]);

        const result = await determineInvoiceStatus({
            transactionStatus: "failed",
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: mockGetDataFromDb,
        });
        expect(result).toBe("pending");
    });

    it("returns 'pending' for pending transaction status", async () => {
        const result = await determineInvoiceStatus({
            transactionStatus: "pending" as any,
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: mockGetDataFromDb,
        });
        expect(result).toBe("pending");
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("returns 'pending' for any unknown status", async () => {
        const result = await determineInvoiceStatus({
            transactionStatus: "refunded" as any,
            invoiceId: "inv1",
            tenantId: "t1",
            models: {},
            getDataFromDb: mockGetDataFromDb,
        });
        expect(result).toBe("pending");
    });
});

// ==================== processPaymentWebhook (mock all deps) ====================

describe("processPaymentWebhook", () => {
    let mockDeps: {
        getDataFromDb: ReturnType<typeof vi.fn>;
        addItemToDb: ReturnType<typeof vi.fn>;
        updateItemFromDb: ReturnType<typeof vi.fn>;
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
        transactions: [],
    };

    const fakeTransaction = {
        _id: "txn1",
    };

    beforeEach(() => {
        mockDeps = {
            getDataFromDb: vi.fn(),
            addItemToDb: vi.fn(),
            updateItemFromDb: vi.fn(),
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

        // Invoice should be updated with status and transaction array
        expect(mockDeps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                id: "inv1",
                data: expect.objectContaining({
                    status: "paid",
                    transactions: expect.arrayContaining(["txn1"]),
                }),
            })
        );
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
            })
        );
    });

    it("does not touch checkout sessions when status is not paid", async () => {
        mockDeps.getDataFromDb
            .mockResolvedValueOnce([fakeInvoice])
            .mockResolvedValueOnce([]); // no existing transactions

        mockDeps.addItemToDb.mockResolvedValue(fakeTransaction);

        await processPaymentWebhook(
            { ...baseParams, status: "pending" as any },
            mockDeps
        );

        // getDataFromDb should be called for invoices and transactions only, not checkoutSessions
        const checkoutSessionCalls = mockDeps.getDataFromDb.mock.calls.filter(
            (call: any[]) => call[0]?.data?.targetModel === "Invoice"
        );
        expect(checkoutSessionCalls).toHaveLength(0);
    });
});
