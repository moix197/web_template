/** "Payment Transactions" of an invoice: who may see it reads the payments, and only their harmless fields. Real route, real database. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { get, openWorkspace, startDatabase } from "./extrasHarness";

vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

type Shop = Awaited<ReturnType<typeof openWorkspace>>;
type Person = Shop["owner"];

let db: TestDbHandle;
let shop: Shop;
const invoiceId = new mongoose.Types.ObjectId();
const otherInvoiceId = new mongoose.Types.ObjectId();

const makePayment = (transactionId: string, overrides: Record<string, unknown> = {}) => ({
    tenantId: shop.tenantId,
    invoiceId,
    transactionId,
    status: "paid",
    amount: 49,
    currency: "USD",
    provider: "paypal",
    payerCustomerId: new mongoose.Types.ObjectId(),
    payerEmail: "payer@example.com",
    paymentMethodId: new mongoose.Types.ObjectId(),
    createdAt: new Date(),
    meta: { payer: { card: "4242" }, access_token: "SECRET" },
    ...overrides,
});

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    shop = await openWorkspace("workshop", {});
    await shop.add("transactions", makePayment("PAY-1"));
    await shop.add("transactions", makePayment("PAY-OTHER-INVOICE", { invoiceId: otherInvoiceId }));
    await shop.add("transactions", makePayment("PAY-RIVAL", { tenantId: shop.rivalId }));
});

const read = async (person: Person, filters: Record<string, unknown>) => {
    const { status, body } = await get("getData", (await import("@/app/api/getData/route")).GET, person, {
        category: "transactions",
        activeTenantId: String(shop.tenantId),
        parentCategory: "invoices",
        filters: JSON.stringify(filters),
    });
    return { status, body, rows: (body.result as { value?: unknown[] } | undefined)?.value ?? [] };
};

describe("the payments of an invoice", () => {
    it("reach the owner with their harmless fields, and nothing the provider sent", async () => {
        const { status, rows } = await read(shop.owner, { invoiceId: String(invoiceId) });
        expect(status).toBe(200);
        expect(rows).toEqual([
            {
                _id: expect.any(String),
                invoiceId: String(invoiceId),
                transactionId: "PAY-1",
                status: "paid",
                amount: 49,
                currency: "USD",
                provider: "paypal",
                createdAt: expect.any(String),
            },
        ]);
    });

    // A filter that counted would answer with no row, and so tell what the field holds
    it.each([
        ["payerEmail", "nobody@example.com"],
        ["payerCustomerId", "64b0000000000000000000aa"],
        ["paymentMethodId", "64b0000000000000000000aa"],
        ["meta.access_token", "WRONG"],
        ["recheck.nextAt", "2020-01-01"],
    ])("cannot be searched by %s", async (field, value) => {
        const { rows } = await read(shop.owner, { invoiceId: String(invoiceId), [field]: value });
        expect(rows).toHaveLength(1);
    });

    it.each(["technician", "guest"])("stay closed to a %s, who may not see invoices", async (role) => {
        const person = await shop.addPerson("tom", role);
        const { body } = await read(person, { invoiceId: String(invoiceId) });
        expect(JSON.stringify(body)).not.toContain("PAY-1");
    });
});
