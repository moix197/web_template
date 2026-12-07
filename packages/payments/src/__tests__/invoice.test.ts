import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
    getDataFromDb: vi.fn(),
    addItemToDb: vi.fn(),
}));
vi.mock("@moix197/db/server", () => db);

import { findOrCreatePaymentInvoice } from "../helpers/invoice";

const TENANT = "64b000000000000000000001";
const makeInvoice = (overrides: Record<string, any> = {}) => ({
    _id: "64b0000000000000000000aa",
    tenantId: TENANT,
    status: "pending",
    amountDue: 57,
    currency: "USD",
    ...overrides,
});
const params = {
    tenantId: TENANT,
    invoiceId: "64b0000000000000000000aa",
    contactId: "64b0000000000000000000cc",
    plan: { _id: "64b0000000000000000000dd", price: 57 },
    provider: "paypal" as const,
    models: {},
};

describe("findOrCreatePaymentInvoice — existing invoice (M9)", () => {
    beforeEach(() => vi.clearAllMocks());

    it("returns a pending invoice scoped to the tenant", async () => {
        db.getDataFromDb.mockResolvedValueOnce([makeInvoice()]);

        const invoice = await findOrCreatePaymentInvoice(params);

        expect(invoice.status).toBe("pending");
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                data: { _id: params.invoiceId, tenantId: TENANT },
            })
        );
    });

    it.each(["paid", "void", "refunded"])(
        "refuses to reuse a %s invoice for a new charge",
        async (status) => {
            db.getDataFromDb.mockResolvedValueOnce([makeInvoice({ status })]);

            await expect(findOrCreatePaymentInvoice(params)).rejects.toThrow(
                "already settled"
            );
            expect(db.addItemToDb).not.toHaveBeenCalled();
        }
    );
});
