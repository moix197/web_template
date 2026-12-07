import { describe, it, expect, vi } from "vitest";
import {
    evaluatePaymentSufficiency,
    resolveInvoiceStatus,
    isInvoiceChargeable,
    assertInvoiceChargeable,
    invoiceStatusesAllowedToReach,
} from "../helpers/invoiceStatus";
import { createRecurringInvoiceAndTransaction } from "../helpers/webhook";
import type { SubscriptionDoc, UpdateItemFromDb } from "../documents";
import { mockAddItemToDb, mockGetDataFromDb } from "./fakeDb";

describe("evaluatePaymentSufficiency", () => {
    const due = { amountDue: 57, dueCurrency: "USD" };

    it("accepts an exact payment in the same currency (case-insensitive)", () => {
        expect(
            evaluatePaymentSufficiency({ ...due, paidAmount: 57, paidCurrency: "usd" })
        ).toEqual({ sufficient: true });
    });

    it("accepts float noise below one minor unit", () => {
        expect(
            evaluatePaymentSufficiency({ amountDue: 0.3, dueCurrency: "USD", paidAmount: 0.1 + 0.2, paidCurrency: "USD" })
                .sufficient
        ).toBe(true);
    });

    it("rejects one minor unit short", () => {
        expect(
            evaluatePaymentSufficiency({ ...due, paidAmount: 56.99, paidCurrency: "USD" })
        ).toEqual({ sufficient: false, reason: "amount_short" });
    });

    it("uses zero-decimal minor units for JPY", () => {
        expect(
            evaluatePaymentSufficiency({ amountDue: 1000, dueCurrency: "JPY", paidAmount: 999.6, paidCurrency: "JPY" })
                .sufficient
        ).toBe(true);
        expect(
            evaluatePaymentSufficiency({ amountDue: 1000, dueCurrency: "JPY", paidAmount: 999, paidCurrency: "JPY" })
                .sufficient
        ).toBe(false);
    });

    it("rejects a currency mismatch even when the number is larger", () => {
        expect(
            evaluatePaymentSufficiency({ ...due, paidAmount: 5000, paidCurrency: "ARS" })
        ).toEqual({ sufficient: false, reason: "currency_mismatch" });
    });

    it("rejects non-numeric / negative amounts", () => {
        expect(
            evaluatePaymentSufficiency({ ...due, paidAmount: "abc", paidCurrency: "USD" }).reason
        ).toBe("invalid_amount");
        expect(
            evaluatePaymentSufficiency({ ...due, paidAmount: -1, paidCurrency: "USD" }).reason
        ).toBe("invalid_amount");
    });
});

describe("invoice status state machine", () => {
    it("keeps paid sticky except for refunds", () => {
        expect(resolveInvoiceStatus("paid", "pending")).toBe("paid");
        expect(resolveInvoiceStatus("paid", "void")).toBe("paid");
        expect(resolveInvoiceStatus("paid", "refunded")).toBe("refunded");
    });

    it("treats refunded as final", () => {
        expect(resolveInvoiceStatus("refunded", "paid")).toBe("refunded");
        expect(resolveInvoiceStatus("refunded", "pending")).toBe("refunded");
    });

    it("lets a real capture settle a void invoice but never reopens it", () => {
        expect(resolveInvoiceStatus("void", "paid")).toBe("paid");
        expect(resolveInvoiceStatus("void", "pending")).toBe("void");
    });

    it("defaults a missing status to pending", () => {
        expect(resolveInvoiceStatus(undefined, "paid")).toBe("paid");
    });

    it("CAS filter for paid excludes refunded and includes pending/void", () => {
        const from = invoiceStatusesAllowedToReach("paid");
        expect(from).toEqual(expect.arrayContaining(["pending", "unpaid", "void", "paid"]));
        expect(from).not.toContain("refunded");
    });
});

describe("isInvoiceChargeable / assertInvoiceChargeable", () => {
    it.each(["paid", "void", "refunded", "failed"])("rejects %s invoices", (status) => {
        expect(isInvoiceChargeable(status)).toBe(false);
        expect(() => assertInvoiceChargeable({ status })).toThrow("already settled");
    });

    it.each(["pending", "unpaid", undefined])("allows %s invoices", (status) => {
        expect(isInvoiceChargeable(status)).toBe(true);
        expect(() => assertInvoiceChargeable({ status })).not.toThrow();
    });
});

describe("createRecurringInvoiceAndTransaction — sufficiency (M8)", () => {
    const makeSubscription = (overrides: Partial<SubscriptionDoc> = {}): SubscriptionDoc => ({
        _id: "sub-1",
        tenantId: "sys-tenant",
        parentModel: "Tenant",
        parent_id: "tenant-1",
        status: "active",
        price: 250,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        billingAccountCustomerId: "cust-1",
        billToDisplay: { name: "A", email: "a@example.com" },
        ...overrides,
    });

    const run = (amount: number, currency: string, sub = makeSubscription()) => {
        const deps = {
            getDataFromDb: mockGetDataFromDb().mockResolvedValue([]),
            addItemToDb: mockAddItemToDb()
                .mockResolvedValueOnce({ _id: "inv-1" })
                .mockResolvedValueOnce({ _id: "txn-1" }),
            updateItemFromDb: vi.fn<UpdateItemFromDb>().mockResolvedValue({}),
        };
        const promise = createRecurringInvoiceAndTransaction(
            {
                subscription: sub,
                saleId: "SALE-1",
                amount,
                currency,
                tenantId: "sys-tenant",
                provider: "paypal",
                meta: {},
                models: {},
            },
            deps
        );
        return { deps, promise };
    };

    type RunDeps = ReturnType<typeof run>["deps"];
    const invoiceInsert = (deps: RunDeps) =>
        deps.addItemToDb.mock.calls.find(([query]) => query.category === "invoices")?.[0].data;
    const periodAdvanced = (deps: RunDeps) =>
        deps.updateItemFromDb.mock.calls.some(([query]) => query.category === "subscriptions");

    it("marks the invoice paid and advances the period when the charge covers the price", async () => {
        const { deps, promise } = run(250, "USD");
        await promise;
        expect(invoiceInsert(deps)).toEqual(
            expect.objectContaining({ status: "paid", amountDue: 250, tenantId: "sys-tenant" })
        );
        expect(periodAdvanced(deps)).toBe(true);
    });

    it("accepts the prorated upgrade amount recorded on the subscription", async () => {
        const { deps, promise } = run(
            80,
            "USD",
            makeSubscription({ meta: { proratedAmount: 80 } })
        );
        await promise;
        expect(invoiceInsert(deps)).toEqual(
            expect.objectContaining({ status: "paid", amountDue: 80 })
        );
    });

    it("records an underpaid charge as pending and does NOT advance the period", async () => {
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const { deps, promise } = run(10, "USD");
        await promise;
        expect(invoiceInsert(deps)).toEqual(
            expect.objectContaining({ status: "pending", amountDue: 250 })
        );
        expect(periodAdvanced(deps)).toBe(false);
        expect(errSpy).toHaveBeenCalled();
        errSpy.mockRestore();
    });

    it("treats a currency mismatch as unpaid", async () => {
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const { deps, promise } = run(250, "ARS");
        await promise;
        expect(invoiceInsert(deps)?.status).toBe("pending");
        expect(periodAdvanced(deps)).toBe(false);
        errSpy.mockRestore();
    });
});
