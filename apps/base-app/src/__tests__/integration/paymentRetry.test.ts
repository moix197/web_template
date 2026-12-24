/**
 * A payer whose payment was declined can pay the same invoice again, once.
 * Real checkout and capture routes with MongoDB; the stand-in for PayPal keeps
 * its documented rules: one capture per order, declined or not, and
 * INSTRUMENT_DECLINED leaves the order open for another way to pay.
 */
import { createHash } from "node:crypto";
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
/** What each order charges. */
const orderAmounts = new Map<string, { amount: number; currency: string }>();
let captureStatus: CaptureResponse["status"] = "paid";
let orders = 0;

const capturePayment = vi.fn(async (orderId: string) => {
    if (captured.has(orderId)) throw new Error("ORDER_ALREADY_CAPTURED");
    const capture: CaptureResponse = { captureId: `CAP-${orderId}`, status: captureStatus, ...(orderAmounts.get(orderId) ?? { amount: 57, currency: "USD" }) };
    captured.set(orderId, capture);
    return capture;
});
const provider: Pick<PaymentProvider, "capturePayment" | "findCapture" | "createOneTimePayment"> = {
    capturePayment,
    findCapture: async (orderId) => captured.get(orderId) ?? null,
    createOneTimePayment: async ({ amount, currency }) => {
        orders += 1;
        const id = `ORDER-${orders}`;
        orderAmounts.set(id, { amount, currency });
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
    orderAmounts.clear();
    captureStatus = "paid";
    orders = 0;
    vi.stubEnv("NEXTAUTH_SECRET", "integration-test-session-secret-0123456789");
    vi.spyOn(console, "error").mockImplementation(() => {});
    [tenantId, planId, accountId, userTenantId] = [newId(), newId(), newId(), newId()];
    await mongoose.connection.collection("plans").insertOne({
        _id: planId, tenantId, name: "Pack", price: 57, totalPrice: 57, currency: "USD", interval: "once", status: "active",
    });
    await mongoose.connection.collection("contacts").insertOne({
        _id: newId(), tenantId, userTenantId, displayName: "Payer", email: "payer@example.com",
    });
    await mongoose.connection.collection("merchantaccounts").insertOne({ _id: accountId, tenantId, provider: "paypal", status: "connected", credentials: { pp_client_id: "app-1" } });
    vi.spyOn(providerRegistry, "resolve").mockReturnValue(() => provider as PaymentProvider);
});
afterEach(() => {
    vi.unstubAllEnvs();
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

describe("the price or the provider changes while an invoice is unpaid", () => {
    const setPlan = (fields: Record<string, unknown>) =>
        mongoose.connection.collection("plans").updateOne({ _id: planId }, { $set: fields });
    /** An unfinished capture is left alone for a few minutes: it may still be running. */
    const abandonCapture = () =>
        Invoice.updateMany({}, { $set: { "captureClaim.claimedAt": new Date(Date.now() - 10 * 60_000) } });

    it.each([
        ["a higher price", { price: 80, totalPrice: 80 }, { amount: 80, currency: "USD" }],
        ["a lower price", { price: 30, totalPrice: 30 }, { amount: 30, currency: "USD" }],
        ["another currency", { currency: "EUR" }, { amount: 57, currency: "EUR" }],
    ])("%s: the same invoice is paid at the new price", async (_label, change, expected) => {
        const old = await checkout();
        await setPlan(change);
        const order = await checkout();
        expect(order).not.toBe(old);
        expect(orderAmounts.get(order)).toEqual(expected);
        expect(await capture(order)).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(await invoices()).toEqual([expect.objectContaining({ status: "paid", amountDue: expected.amount, currency: expected.currency })]);
    });

    it("another provider: the invoice names the new one", async () => {
        await checkout();
        await Invoice.updateMany({}, { $set: { provider: "mercadopago" } });
        const order = await checkout();
        expect(await capture(order)).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(await invoices()).toEqual([expect.objectContaining({ provider: "paypal" })]);
    });

    it("another account of the same provider: its own order, not the old account's", async () => {
        const old = await checkout();
        // A provider has one account per workspace: it was removed and connected again.
        await mongoose.connection.collection("merchantaccounts").deleteMany({ _id: accountId });
        accountId = newId();
        await mongoose.connection.collection("merchantaccounts").insertOne({ _id: accountId, tenantId, provider: "paypal", status: "connected", credentials: { pp_client_id: "app-1" } });
        expect(await checkout()).not.toBe(old);
    });

    it("an order made at the old price is not captured any more, and nothing is charged", async () => {
        const old = await checkout();
        await setPlan({ price: 80, totalPrice: 80 });
        await checkout();
        const answer = await capture(old);
        expect(answer).toMatchObject({ err: true, data: { retry: "new_order" } });
        expect(answer.message).toContain("price");
        expect(capturePayment).not.toHaveBeenCalled();
    });

    it("a price that changes while the old order is being captured: the invoice keeps the price that is charged", async () => {
        const old = await checkout();
        await setPlan({ price: 80, totalPrice: 80 });
        let during: Answer | undefined;
        capturePayment.mockImplementationOnce(async (orderId) => {
            during = await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) });
            const result: CaptureResponse = { captureId: `CAP-${orderId}`, status: "paid", amount: 57, currency: "USD" };
            captured.set(orderId, result);
            return result;
        });
        expect(await capture(old)).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(during).toMatchObject({ err: true, message: expect.stringContaining("already being processed") });
        expect(await invoices()).toEqual([expect.objectContaining({ status: "paid", amountDue: 57 })]);
        expect(paidOrders()).toBe(1);
    });

    it("an unfinished capture that did take the money: recorded, never charged at the new price", async () => {
        const old = await checkout();
        capturePayment.mockImplementationOnce(async (orderId) => {
            void orderId;
            throw new Error("timeout");
        });
        expect((await capture(old)).err).toBe(true);
        captured.set(old, { captureId: `CAP-${old}`, status: "paid", amount: 57, currency: "USD" });
        await abandonCapture();
        await setPlan({ price: 80, totalPrice: 80 });

        expect((await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) })).message).toContain("already settled");
        expect(await invoices()).toEqual([expect.objectContaining({ status: "paid", amountDue: 57 })]);
    });

    it("an unfinished capture that took nothing: the invoice moves to the new price", async () => {
        const old = await checkout();
        capturePayment.mockRejectedValueOnce(new Error("timeout"));
        await capture(old);
        await abandonCapture();
        await setPlan({ price: 80, totalPrice: 80 });
        expect(orderAmounts.get(await checkout())?.amount).toBe(80);
    });

    it("a payment on hold keeps the old price until it ends", async () => {
        const old = await checkout();
        captureStatus = "pending";
        await capture(old);
        await setPlan({ price: 80, totalPrice: 80 });
        const answer = await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) });
        expect(answer).toMatchObject({ err: true, message: expect.stringContaining("already being processed") });
        expect((await invoices())[0]?.amountDue).toBe(57);
    });

    it("buying it again after it is paid is refused with a reason", async () => {
        await capture(await checkout());
        const answer = await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) });
        expect(answer).toMatchObject({ err: true, message: expect.stringContaining("already has an invoice") });
        expect(await invoices()).toHaveLength(1);
    });

    it("two first checkouts at once end on one invoice, both with an order", async () => {
        const both = await Promise.all([checkout(), checkout()]);
        expect(both).toHaveLength(2);
        expect(await invoices()).toHaveLength(1);
    });
});

describe("money that is recorded, or on its way, is never charged again", () => {
    const setPrice = (price: number) => mongoose.connection.collection("plans").updateOne({ _id: planId }, { $set: { price, totalPrice: price } });
    const tryCheckout = () => call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) });

    /** The payment is recorded as paid, but the app stopped before the invoice was. */
    async function paidButInvoiceOpen() {
        const first = await checkout();
        await capture(first);
        await Invoice.updateMany({}, { $set: { status: "pending" } });
        await CheckoutSession.deleteMany({});
    }

    it("another order of an invoice whose payment is recorded is not captured; the invoice is put right", async () => {
        await paidButInvoiceOpen();
        const answer = await capture(await checkout());
        expect(answer).toMatchObject({ err: true, message: expect.stringContaining("already settled") });
        expect(paidOrders()).toBe(1);
        expect((await invoices())[0]).toMatchObject({ status: "paid" });
    });

    it("the same after the price went up: the payment counts at its own price", async () => {
        await paidButInvoiceOpen();
        await setPrice(80);
        expect((await tryCheckout()).message).toContain("already settled");
        expect((await invoices())[0]).toMatchObject({ status: "paid", amountDue: 57 });
    });

    it("a new customer who opens the checkout twice at once has one contact and one invoice", async () => {
        await mongoose.connection.collection("contacts").deleteMany({});
        const both = await Promise.all([checkout(), checkout(), checkout()]);
        expect(await mongoose.connection.collection("contacts").countDocuments()).toBe(1);
        expect(await invoices()).toHaveLength(1);
        for (const order of both) await capture(order);
        expect(paidOrders()).toBe(1);
    });

    it.each(["a claim", "a pending payment"])("%s that nobody can look up any more holds the old price for 7 days, not for good", async (kind) => {
        const old = await checkout();
        if (kind === "a claim") capturePayment.mockRejectedValueOnce(new Error("timeout"));
        else captureStatus = "pending";
        const lookUp = vi.spyOn(provider, "findCapture").mockRejectedValue(new Error("account gone"));
        await capture(old);
        captureStatus = "paid";
        await setPrice(80);
        const age = async (days: number) => {
            const date = new Date(Date.now() - days * 24 * 3_600_000);
            await Invoice.collection.updateMany({ captureClaim: { $exists: true } }, { $set: { "captureClaim.claimedAt": date } });
            await Transactions.collection.updateMany({}, { $set: { createdAt: date }, $unset: { recheck: "" } });
            await Invoice.collection.updateMany({}, { $unset: { "captureClaim.recheck": "" } });
        };
        await age(6);
        expect((await tryCheckout()).message).toContain("already being processed");
        await age(8);
        const order = await checkout();
        expect(orderAmounts.get(order)?.amount).toBe(80);
        expect(await capture(order)).toMatchObject({ data: { invoiceStatus: "paid" } });
        lookUp.mockRestore();
    });

    it("a payment PayPal still has on hold keeps the old price at any age", async () => {
        const old = await checkout();
        captureStatus = "pending";
        await capture(old);
        await setPrice(80);
        await Transactions.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - 8 * 24 * 3_600_000) } });
        expect((await tryCheckout()).message).toContain("already being processed");
        // Asked again within the minute: nothing new is known, so nothing changes either.
        expect((await tryCheckout()).message).toContain("already being processed");
        expect((await invoices())[0]?.amountDue).toBe(57);
    });

    it("a capture of version 1.0.0 that PayPal knows and never made does not hold up a new price", async () => {
        const old = await checkout();
        capturePayment.mockRejectedValueOnce(new Error("timeout"));
        await capture(old);
        const left = { $set: { "captureClaim.claimedAt": new Date(Date.now() - 3_600_000) }, $unset: { "captureClaim.providerApp": "" } };
        await Invoice.collection.updateMany({}, left);
        await setPrice(80);
        expect(orderAmounts.get(await checkout())?.amount).toBe(80);
    });

    it("a member with two contacts keeps paying as the first one", async () => {
        await checkout();
        await mongoose.connection.collection("contacts").updateMany({}, { $set: { createdAt: new Date(Date.now() - 3_600_000) } });
        const second = { _id: new mongoose.Types.ObjectId("000000000000000000000001"), tenantId, userTenantId, displayName: "Second", email: "second@example.com" };
        await mongoose.connection.collection("contacts").insertOne({ ...second, createdAt: new Date() });
        await checkout();
        expect(await invoices()).toHaveLength(1);
    });

    it("a waiting customer is not held up by the job's pauses, and PayPal is asked at most once a minute", async () => {
        const old = await checkout();
        capturePayment.mockRejectedValueOnce(new Error("timeout"));
        await capture(old);
        await setPrice(80);
        const recheck = (minutesAgo: number) => {
            // Checked 6 times; the next one of the job is 8 hours after the last.
            const last = Date.now() - minutesAgo * 60_000;
            return { $set: { "captureClaim.claimedAt": new Date(Date.now() - 3_600_000), "captureClaim.recheck": { count: 6, nextAt: new Date(last + 8 * 3_600_000) } } };
        };
        await Invoice.collection.updateMany({}, recheck(0.5));
        expect((await tryCheckout()).message).toContain("already being processed");
        await Invoice.collection.updateMany({}, recheck(2));
        expect(orderAmounts.get(await checkout())?.amount).toBe(80);
    });
});

describe("several customers of a workspace", () => {
    /** Another member, with a contact of their own. */
    async function nextCustomer() {
        userTenantId = newId();
        await mongoose.connection.collection("contacts").insertOne({ _id: newId(), tenantId, userTenantId, displayName: "Next", email: "next@example.com" });
    }

    it("each buys the same one-time plan, and has one invoice for it", async () => {
        await capture(await checkout());
        await nextCustomer();
        const order = await checkout();
        await checkout();
        expect(await capture(order)).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect((await invoices()).map(({ status }) => status)).toEqual(["paid", "paid"]);
        expect(paidOrders()).toBe(2);
    });

    it("a record of the app still has one invoice, whoever pays", async () => {
        await checkout();
        await Invoice.updateMany({}, { $set: { parentModel: "Repair" } });
        const [invoice] = await invoices();
        const { _id, seqId, ...copy } = invoice ?? {};
        void _id;
        await expect(Invoice.create({ ...copy, seqId: Number(seqId) + 1, payerCustomerId: newId() })).rejects.toThrow(/E11000/);
    });
});

describe("what a one-time plan included when it was sold", () => {
    const CONTENTS = { features: [{ description: "Pick-up", isActive: true }], includedInspections: [{ kind: "Brakes", times: 2 }], limits: { visits: 3 } };
    const LATER = { features: [{ description: "Nothing", isActive: true }], includedInspections: [], limits: { visits: 1 } };
    const change = (values: Record<string, unknown>) => mongoose.connection.collection("plans").updateOne({ _id: planId }, { $set: values });
    const kept = async () => {
        const [invoice] = await mongoose.connection.collection("invoices").find().toArray();
        return { planName: invoice?.planName, planContents: invoice?.planContents };
    };
    const copyOf = (name: string, contents: object) => ({ planName: name, planContents: { interval: "once", ...contents, savedAt: expect.any(Date) } });
    const changeLater = () => change({ ...LATER, name: "Pack 2" });
    beforeEach(() => change({ ...CONTENTS, notes: "Costs us 40", meta: { cost: 40 } }));

    it("is kept with the invoice: a later change of the plan does not reach a paid one", async () => {
        await capture(await checkout());
        await changeLater();
        expect((await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) })).err).toBe(true);
        expect(await kept()).toEqual(copyOf("Pack", CONTENTS));
    });

    it("is the plan's, whatever the browser sends", async () => {
        await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId), planName: "Free", planContents: { features: ["A free car"] } });
        expect(await kept()).toEqual(copyOf("Pack", CONTENTS));
    });

    it("an unpaid invoice opened again gets what the plan includes now, also at the same price", async () => {
        const first = await checkout();
        await changeLater();
        expect(await checkout()).toBe(first);
        expect(await kept()).toEqual(copyOf("Pack 2", LATER));
        expect(await invoices()).toHaveLength(1);
    });

    it("an unpaid invoice of version 1.0.0 gets its copy when it is opened again", async () => {
        await checkout();
        await Invoice.collection.updateMany({}, { $unset: { planName: "", planContents: "" } });
        await checkout();
        expect(await kept()).toEqual(copyOf("Pack", CONTENTS));
    });

    it("opened again unchanged, nothing is written", async () => {
        await checkout();
        const before = await Invoice.collection.findOne();
        await checkout();
        expect(await Invoice.collection.findOne()).toEqual(before);
    });

    it("a payment on its way keeps what was bought; once it is denied, the next order pays for what the plan includes then", async () => {
        const first = await checkout();
        captureStatus = "pending";
        await capture(first);
        await CheckoutSession.updateMany({}, { $set: { status: "expired" } });
        await changeLater();
        // An order made now could be captured after the denial, for contents the invoice does not name.
        const during = await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) });
        expect(during).toMatchObject({ err: true, message: expect.stringContaining("already being processed") });
        expect(await kept()).toEqual(copyOf("Pack", CONTENTS));

        await notify(`CAP-${first}`, "failed");
        captureStatus = "paid";
        expect(await capture(await checkout())).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(await kept()).toEqual(copyOf("Pack 2", LATER));
    });

    it("a payment recorded just before the app stopped keeps what was bought", async () => {
        await capture(await checkout());
        await Invoice.updateMany({}, { $set: { status: "pending" } });
        await changeLater();
        expect((await call(checkoutRoute, { planId: String(planId), merchantAccountId: String(accountId) })).message).toContain("already settled");
        expect(await kept()).toEqual(copyOf("Pack", CONTENTS));
        expect((await invoices())[0]?.status).toBe("paid");
    });
});

it("the id of a customer's own contact does not tell which member it is", async () => {
    await mongoose.connection.collection("contacts").deleteMany({});
    await checkout();
    const contact = await mongoose.connection.collection("contacts").findOne();
    const plain = createHash("sha256").update(`contact:${tenantId}:${userTenantId}`).digest("hex").slice(0, 24);
    expect(String(contact?.userTenantId)).toBe(String(userTenantId));
    expect(String(contact?._id)).not.toBe(plain);
});
