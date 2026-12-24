import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
    getDataFromDb: vi.fn(),
    addItemToDb: vi.fn(),
}));
vi.mock("@moix197/db/server", () => db);

import { findOrCreatePaymentInvoice } from "../helpers/invoice";
import type { InvoiceDoc } from "../documents";

const TENANT = "64b000000000000000000001";
const makeInvoice = (overrides: Partial<InvoiceDoc> = {}) => ({
    _id: "64b0000000000000000000aa",
    tenantId: TENANT,
    kind: "one_time",
    parentModel: "Plan",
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

    it.each<InvoiceDoc["status"]>(["paid", "void", "refunded"])(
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

describe("findOrCreatePaymentInvoice — checkout target allowlist", () => {
    beforeEach(() => vi.clearAllMocks());

    it.each<[string, Partial<InvoiceDoc>]>([
        ["a platform subscription invoice", { parentModel: "Subscription" }],
        ["a recurring invoice", { kind: "recurring" }],
        ["an invoice linked to a subscription", { subscriptionId: "64b0000000000000000000ee" }],
    ])("refuses to charge %s", async (_label, overrides) => {
        db.getDataFromDb.mockResolvedValueOnce([makeInvoice(overrides)]);

        await expect(findOrCreatePaymentInvoice(params)).rejects.toThrow(
            "cannot be paid through checkout"
        );
    });

    it("never creates an invoice for a non-allowlisted parent model", async () => {
        await expect(
            findOrCreatePaymentInvoice({
                ...params,
                invoiceId: undefined,
                parentModel: "Subscription",
                parentId: "64b0000000000000000000ee",
            })
        ).rejects.toThrow("cannot be paid through checkout");
        expect(db.getDataFromDb).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
    });

    it("creates and charges an invoice for the app's own record only when the app lists it", async () => {
        const visit = { ...params, invoiceId: undefined, parentModel: "Visit", parentId: "64b0000000000000000000ff" };
        await expect(findOrCreatePaymentInvoice(visit)).rejects.toThrow("cannot be paid through checkout");
        expect(db.addItemToDb).not.toHaveBeenCalled();

        const appParents = { Visit: "visits" };
        db.getDataFromDb.mockResolvedValueOnce([{ _id: params.contactId, displayName: "C", email: "c@x.com" }]);
        db.addItemToDb.mockResolvedValueOnce(makeInvoice({ parentModel: "Visit" }));
        await findOrCreatePaymentInvoice({ ...visit, appParents });
        expect(db.addItemToDb).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ parentModel: "Visit", parent_id: visit.parentId }) }));

        db.getDataFromDb.mockResolvedValueOnce([makeInvoice({ parentModel: "Visit" })]);
        await expect(findOrCreatePaymentInvoice({ ...params, appParents })).resolves.toMatchObject({ parentModel: "Visit" });
    });

    it("creates a pending invoice for the plan by default", async () => {
        db.getDataFromDb.mockResolvedValueOnce([{ _id: params.contactId, displayName: "C", email: "c@x.com" }]);
        db.addItemToDb.mockResolvedValueOnce(makeInvoice());

        await findOrCreatePaymentInvoice({ ...params, invoiceId: undefined });

        expect(db.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                data: expect.objectContaining({
                    tenantId: TENANT,
                    parentModel: "Plan",
                    parent_id: params.plan._id,
                    status: "pending",
                }),
            })
        );
    });
});
