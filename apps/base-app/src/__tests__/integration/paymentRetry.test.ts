/**
 * A payer whose payment was declined can pay the same invoice again, once.
 * Real checkout and capture routes with MongoDB; the stand-in for PayPal keeps
 * its documented rules: one capture per order, declined or not, and
 * INSTRUMENT_DECLINED leaves the order open for another way to pay.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type Types } from "mongoose";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import {
    CaptureRejectedError,
    processPaymentWebhook,
    providerRegistry,
    type CaptureResponse,
    type PaymentProvider,
} from "@moix197/payments/server";
import CheckoutSession from "@/data/models/CheckoutSession.model";
import Invoice from "@/data/models/Invoice.model";
import Transactions from "@/data/models/Transactions.model";
import { basicModels } from "@/data/models/models";

const ctx = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/customApiHandler", async () => {
    const { apiHandler } = await import("@moix197/next-server/src/api/handlers/handler");
    return { customApiHandler: (handlers: Parameters<typeof apiHandler>[0]) => apiHandler(handlers) };
});
vi.mock("@moix197/next-server", async (original) => ({
    ...(await original<typeof import("@moix197/next-server")>()),
    getRequestContext: () => ctx.current,
}));

import { POST as captureRoute } from "@/app/api/payments/capture/route";
import { POST as checkoutRoute } from "@/app/api/payments/checkout/route";

const newId = () => new mongoose.Types.ObjectId();
const captured = new Map<string, CaptureResponse>();
let captureStatus: CaptureResponse["status"] = "paid";
let orders = 0;

const capturePayment = vi.fn(async (orderId: string) => {
    if (captured.has(orderId)) throw new Error("ORDER_ALREADY_CAPTURED");
    const capture: CaptureResponse = { captureId: `CAP-${orderId}`, status: captureStatus, amount: 57, currency: "USD" };
    captured.set(orderId, capture);
    return capture;
});
const provider: Pick<PaymentProvider, "capturePayment" | "findCapture" | "createOneTimePayment"> = {
    capturePayment,
    findCapture: async (orderId) => captured.get(orderId) ?? null,
    createOneTimePayment: async () => {
        orders += 1;
        const id = `ORDER-${orders}`;
        return { sessionId: id, providerSessionId: id, approvalUrl: `https://paypal.test/${id}` };
    },
};

let db: TestDbHandle;
let tenantId: Types.ObjectId;
let planId: Types.ObjectId;
let accountId: Types.ObjectId;
let userTenantId: Types.ObjectId;

type Answer = { err?: boolean; message: string; data?: { orderId?: string; invoiceStatus?: string; retry?: string } };
async function call(route: (req: Request) => Promise<Response>, body: Record<string, unknown>): Promise<Answer> {
    ctx.current = {
        body, tenantId: String(tenantId), userTenant: { _id: userTenantId, tenantId: { _id: tenantId, industry: null } },
        userToken: { name: "Payer", email: "payer@example.com" },
    };
    return (await route(new Request("http://localhost/api/payments/x", { method: "POST" }))).json();
}
async function checkout(): Promise<string> {
    const answer = await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) });
    if (!answer.data?.orderId) throw new Error(`checkout failed: ${answer.message}`);
    return answer.data.orderId;
}
const capture = (orderId: string) => call(captureRoute, { orderId });
const invoices = () => Invoice.find().lean();
const paidOrders = () => [...captured.values()].filter((c) => c.status === "paid").length;

/** PayPal's notification about a capture, as the webhook dispatcher records it. */
async function notify(captureId: string, status: "failed" | "pending" | "paid") {
    const [invoice] = await invoices();
    if (!invoice) throw new Error("no invoice");
    return processPaymentWebhook(
        {
            tenantId: String(tenantId), invoiceId: String(invoice._id), captureId, amount: 57, currency: "USD", status,
            provider: "paypal", payerCustomerId: String(invoice.payerCustomerId), payerEmail: "payer@example.com", meta: {}, models: basicModels,
        },
        { getDataFromDb, addItemToDb, updateItemFromDb },
    );
}

beforeAll(async () => {
    db = await setupTestDb();
    await Invoice.init();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    vi.clearAllMocks();
    captured.clear();
    captureStatus = "paid";
    orders = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
    [tenantId, planId, accountId, userTenantId] = [newId(), newId(), newId(), newId()];
    await mongoose.connection.collection("plans").insertOne({
        _id: planId, tenantId, name: "Pack", price: 57, totalPrice: 57, currency: "USD", interval: "once", status: "active",
    });
    await mongoose.connection.collection("contacts").insertOne({
        _id: newId(), tenantId, userTenantId, displayName: "Payer", email: "payer@example.com",
    });
    await mongoose.connection.collection("merchantaccounts").insertOne({ _id: accountId, tenantId, provider: "paypal", status: "connected", credentials: {} });
    vi.spyOn(providerRegistry, "resolve").mockReturnValue(() => provider as PaymentProvider);
});
afterEach(() => {
    vi.restoreAllMocks();
});

describe("paying again after a declined payment", () => {
    it("a declined capture leaves the invoice payable with a new order, and it is paid once", async () => {
        const first = await checkout();
        captureStatus = "failed";
        expect(await capture(first)).toMatchObject({ err: true, data: { retry: "new_order" } });
        expect((await invoices())[0]?.status).toBe("pending");

        captureStatus = "paid";
        const second = await checkout();
        expect(second).not.toBe(first);
        expect(await capture(second)).toMatchObject({ data: { invoiceStatus: "paid" } });

        expect(await invoices()).toEqual([expect.objectContaining({ status: "paid" })]);
        expect(paidOrders()).toBe(1);
        // Neither order can charge again.
        expect((await capture(first)).err).toBe(true);
        expect((await capture(second)).err).toBe(true);
        expect(paidOrders()).toBe(1);
    });

    it("INSTRUMENT_DECLINED: the same order is approved again and charged once", async () => {
        const order = await checkout();
        capturePayment.mockRejectedValueOnce(new CaptureRejectedError("INSTRUMENT_DECLINED", true));
        expect(await capture(order)).toMatchObject({ err: true, data: { retry: "same_order" } });

        expect(await checkout()).toBe(order);
        expect(await capture(order)).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(paidOrders()).toBe(1);
    });

    it("an order PayPal refuses for good is replaced", async () => {
        const order = await checkout();
        capturePayment.mockRejectedValueOnce(new CaptureRejectedError("ORDER_EXPIRED", false));
        expect(await capture(order)).toMatchObject({ err: true, data: { retry: "new_order" } });
        expect(await checkout()).not.toBe(order);
    });

    it("a payment on hold blocks another one; once it is denied the invoice can be paid", async () => {
        const first = await checkout();
        captureStatus = "pending";
        await capture(first);
        await CheckoutSession.updateMany({}, { $set: { status: "expired" } });
        captureStatus = "paid";
        const second = await checkout();
        expect((await capture(second)).err).toBe(true);
        expect(paidOrders()).toBe(0);

        await notify(`CAP-${first}`, "failed");
        const third = await checkout();
        expect(await capture(third)).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(paidOrders()).toBe(1);
    });

    it("a late or repeated denial never reopens an invoice paid meanwhile", async () => {
        const first = await checkout();
        captureStatus = "failed";
        await capture(first);
        captureStatus = "paid";
        await capture(await checkout());

        await notify(`CAP-${first}`, "failed");

        expect((await invoices())[0]?.status).toBe("paid");
        expect(await Transactions.countDocuments({ status: "paid" })).toBe(1);
    });

    it("a denial never reopens an invoice that was voided on purpose", async () => {
        await checkout();
        await Invoice.updateMany({}, { $set: { status: "void" } });
        await notify("CAP-ORDER-1", "failed");
        expect((await invoices())[0]?.status).toBe("void");
    });

    it("an abandoned checkout, whose session was deleted after 30 minutes, can be started again", async () => {
        const first = await checkout();
        await CheckoutSession.deleteMany({});
        expect(await checkout()).not.toBe(first);
        expect(await invoices()).toHaveLength(1);
    });
});
