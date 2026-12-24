/**
 * One invoice is charged once, whatever the timing: real capture route and
 * MongoDB, and a stand-in for PayPal that keeps PayPal's own rule (an order is
 * captured once, a second try answers ORDER_ALREADY_CAPTURED). Two requests
 * share nothing but the database, like two app instances.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type Types } from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { CaptureRejectedError, OrderNotFoundError, providerRegistry, type CaptureResponse, type PaymentProvider } from "@moix197/payments/server";
import CheckoutSession from "@/data/models/CheckoutSession.model";
import Invoice from "@/data/models/Invoice.model";
import Transactions from "@/data/models/Transactions.model";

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

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const newId = () => new mongoose.Types.ObjectId();

/** Orders PayPal has captured, and how the next capture call behaves. */
const captured = new Map<string, CaptureResponse>();
let beforeAnswer: (orderId: string) => Promise<void> | void = () => {};
let captureStatus: CaptureResponse["status"] = "paid";

const capturePayment = vi.fn(async (orderId: string) => {
    if (captured.has(orderId)) throw new Error("ORDER_ALREADY_CAPTURED");
    const capture: CaptureResponse = { captureId: `CAP-${orderId}`, status: captureStatus, amount: 57, currency: "USD" };
    captured.set(orderId, capture);
    await beforeAnswer(orderId);
    return capture;
});
const findCapture = vi.fn(async (orderId: string) => captured.get(orderId) ?? null);

let db: TestDbHandle;
let tenantId: Types.ObjectId;
let accountId: Types.ObjectId;
let invoiceId: Types.ObjectId;

const addOrder = (providerSessionId: string) =>
    CheckoutSession.create({
        tenantId, kind: "one_time", targetModel: "Invoice", targetId: invoiceId, provider: "paypal", merchantAccountId: accountId,
        amount: 57, currency: "USD", providerSessionId, status: "pending", billToModel: "contacts", billToId: newId(),
    });

async function capture(orderId: string) {
    ctx.current = { body: { orderId }, userTenant: { tenantId: { _id: tenantId } }, tenantId: String(tenantId) };
    const response = await captureRoute(new Request("http://localhost/api/payments/capture", { method: "POST" }));
    const json: { err?: boolean; message: string; data?: { invoiceStatus: string } } = await response.json();
    return json;
}

const readInvoice = async () => {
    const row = await Invoice.findById(invoiceId).lean();
    if (!row) throw new Error("no invoice");
    return row;
};
/** Time passes for an attempt that never finished. */
const ageClaim = (ms: number) =>
    Invoice.updateOne({ _id: invoiceId }, { $set: { "captureClaim.claimedAt": new Date(Date.now() - ms) } });
const moneyTaken = () => [...captured.values()].filter((c) => c.status === "paid").length;

beforeAll(async () => {
    db = await setupTestDb();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    vi.clearAllMocks();
    captured.clear();
    beforeAnswer = () => {};
    captureStatus = "paid";
    vi.spyOn(console, "error").mockImplementation(() => {});
    [tenantId, accountId] = [newId(), newId()];
    const contactId = newId();
    const invoice = await Invoice.create({
        tenantId, kind: "one_time", parentModel: "Plan", parent_id: newId(), payerCustomerId: contactId,
        billToName: "Payer", billToEmail: "payer@example.com", provider: "paypal", amountDue: 57, currency: "USD", status: "pending",
    });
    invoiceId = invoice._id;
    await mongoose.connection.collection("merchantaccounts").insertOne({ _id: accountId, tenantId, provider: "paypal", status: "connected", credentials: {} });
    await addOrder("A");
    await addOrder("B");
    const provider: Pick<PaymentProvider, "capturePayment" | "findCapture"> = { capturePayment, findCapture };
    vi.spyOn(providerRegistry, "resolve").mockReturnValue(() => provider as PaymentProvider);
});
afterEach(() => {
    vi.restoreAllMocks();
});

describe("two captures of one invoice at the same instant", () => {
    it.each([
        ["two orders", ["A", "B"]],
        ["the same order twice", ["A", "A"]],
        ["many requests", ["A", "B", "A", "B", "A", "B"]],
    ])("%s: one is charged, the others are told so", async (_label, orders) => {
        beforeAnswer = () => new Promise((resolve) => setTimeout(resolve, 20));

        const answers = await Promise.all(orders.map(capture));

        expect(capturePayment).toHaveBeenCalledTimes(1);
        expect(moneyTaken()).toBe(1);
        expect(answers.filter((a) => a.data?.invoiceStatus === "paid")).toHaveLength(1);
        expect(answers.filter((a) => a.err)).toHaveLength(orders.length - 1);
        expect(await Transactions.countDocuments()).toBe(1);
        const invoice = await readInvoice();
        expect(invoice.status).toBe("paid");
        expect(invoice.captureClaim).toBeUndefined();
    });

    it("a second order after a pending one is refused", async () => {
        captureStatus = "pending";
        expect((await capture("A")).err).toBeFalsy();
        expect(await capture("B")).toMatchObject({ err: true, message: expect.stringContaining("being processed") });
        expect(capturePayment).toHaveBeenCalledTimes(1);
    });
});

describe("a pending capture PayPal settles without a notification reaching us", () => {
    const settle = (orderId: string, status: CaptureResponse["status"]) => {
        const capture = captured.get(orderId);
        if (capture) captured.set(orderId, { ...capture, status });
    };
    const agePayment = (ms: number) =>
        Transactions.collection.updateOne({ transactionId: "CAP-A" }, { $set: { createdAt: new Date(Date.now() - ms) } });
    beforeEach(async () => {
        captureStatus = "pending";
        await capture("A");
        captureStatus = "paid";
        capturePayment.mockClear();
    });

    it.each([["the next day", DAY], ["after two weeks", 14 * DAY]])("paid, %s: recorded, not charged again", async (_label, age) => {
        settle("A", "paid");
        await agePayment(age);
        expect(await capture("B")).toMatchObject({ err: true, message: expect.stringContaining("not charged again") });
        expect(capturePayment).not.toHaveBeenCalled();
        expect(await Transactions.find().lean()).toEqual([expect.objectContaining({ transactionId: "CAP-A", status: "paid" })]);
        expect((await readInvoice()).status).toBe("paid");
    });

    it("declined: another order pays at once", async () => {
        settle("A", "failed");
        expect(await capture("B")).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(moneyTaken()).toBe(1);
    });

    it("still pending after two weeks: not charged again", async () => {
        await agePayment(14 * DAY);
        expect((await capture("B")).message).toContain("being processed");
        expect(capturePayment).not.toHaveBeenCalled();
    });

    it("PayPal can no longer be asked: blocked for a week, not for ever", async () => {
        findCapture.mockRejectedValue(new Error("no such account"));
        expect((await capture("B")).message).toContain("being processed");
        await agePayment(8 * DAY);
        expect(await capture("B")).toMatchObject({ data: { invoiceStatus: "paid" } });
        findCapture.mockImplementation(async (orderId: string) => captured.get(orderId) ?? null);
    });
});

describe("several pending payments of one invoice", () => {
    const addPending = (orderId: string, createdAt: Date, providerStatus: CaptureResponse["status"]) => {
        captured.set(orderId, { captureId: `CAP-${orderId}`, status: providerStatus, amount: 57, currency: "USD" });
        return Transactions.create({
            tenantId, invoiceId, transactionId: `CAP-${orderId}`, status: "pending", amount: 57, currency: "USD", provider: "paypal",
            payerCustomerId: newId(), payerEmail: "payer@example.com", createdAt, meta: { source: "capture", orderId, merchantAccountId: String(accountId) },
        });
    };

    it("an older one was paid, the newest declined: the money is found and nothing is charged", async () => {
        await addPending("A", new Date(Date.now() - 2 * DAY), "paid");
        await addPending("OLD", new Date(Date.now() - DAY), "failed");

        expect(await capture("B")).toMatchObject({ err: true, message: expect.stringContaining("not charged again") });

        expect(capturePayment).not.toHaveBeenCalled();
        expect((await readInvoice()).status).toBe("paid");
    });

    it("all declined: another order pays", async () => {
        await addPending("A", new Date(Date.now() - 2 * DAY), "failed");
        await addPending("OLD", new Date(Date.now() - DAY), "failed");
        expect(await capture("B")).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(await Transactions.countDocuments({ status: "failed" })).toBe(2);
    });

    it("every look-up starts the time of the lock again, so nobody takes it over meanwhile", async () => {
        await addPending("A", new Date(Date.now() - 2 * DAY), "failed");
        await addPending("OLD", new Date(Date.now() - DAY), "failed");
        findCapture.mockImplementation(async (orderId: string) => {
            await ageClaim(2 * MINUTE);
            return captured.get(orderId) ?? null;
        });
        let age = Number.NaN;
        beforeAnswer = async () => {
            age = Date.now() - new Date((await readInvoice()).captureClaim?.claimedAt ?? 0).getTime();
        };
        await capture("B");
        findCapture.mockImplementation(async (orderId: string) => captured.get(orderId) ?? null);
        expect(age).toBeLessThan(MINUTE);
    });
});

describe("a crash between the lock and PayPal's answer", () => {
    /** The attempt for `orderId` died; `charged`: PayPal had already taken the money. */
    async function crash(orderId: string, charged: boolean) {
        await Invoice.updateOne({ _id: invoiceId }, {
            $set: { captureClaim: { token: "dead", claimedAt: new Date(), orderId, provider: "paypal", merchantAccountId: accountId } },
        });
        if (charged) captured.set(orderId, { captureId: `CAP-${orderId}`, status: "paid", amount: 57, currency: "USD" });
    }

    it("blocks while that attempt may still be running", async () => {
        await crash("A", false);
        expect((await capture("B")).message).toContain("being processed");
        expect(capturePayment).not.toHaveBeenCalled();
    });

    it("the money had moved: another order records it and is not charged", async () => {
        await crash("A", true);
        await ageClaim(10 * MINUTE);

        expect(await capture("B")).toMatchObject({ err: true, message: expect.stringContaining("not charged again") });

        expect(capturePayment).not.toHaveBeenCalled();
        expect(await Transactions.find().lean()).toEqual([expect.objectContaining({ transactionId: "CAP-A", status: "paid" })]);
        expect((await readInvoice()).status).toBe("paid");
    });

    it("the money had moved: trying the same order again answers with the payment", async () => {
        await crash("A", true);
        await ageClaim(10 * MINUTE);
        expect(await capture("A")).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(capturePayment).not.toHaveBeenCalled();
    });

    it("no money had moved: the invoice can be paid, by one of two at once", async () => {
        await crash("A", false);
        await ageClaim(10 * MINUTE);

        const answers = await Promise.all([capture("B"), capture("A")]);

        expect(answers.filter((a) => a.data?.invoiceStatus === "paid")).toHaveLength(1);
        expect(moneyTaken()).toBe(1);
        expect((await readInvoice()).status).toBe("paid");
    });

    it("PayPal cannot be asked: stays closed, and opens once it can", async () => {
        await crash("A", true);
        await ageClaim(10 * MINUTE);
        findCapture.mockRejectedValueOnce(new Error("timeout"));
        expect((await capture("B")).err).toBe(true);
        expect(capturePayment).not.toHaveBeenCalled();

        await capture("B");
        expect((await readInvoice()).status).toBe("paid");
        expect(moneyTaken()).toBe(1);
    });

    it("the money had moved: found however long ago it was", async () => {
        await crash("A", true);
        await ageClaim(8 * DAY);
        expect(await capture("B")).toMatchObject({ err: true, message: expect.stringContaining("not charged again") });
        expect(moneyTaken()).toBe(1);
        expect((await readInvoice()).status).toBe("paid");
    });

    it("the account is gone for good: not blocked for ever", async () => {
        await crash("A", false);
        await Invoice.updateOne({ _id: invoiceId }, { $set: { "captureClaim.merchantAccountId": newId() } });
        await ageClaim(10 * MINUTE);
        expect((await capture("B")).err).toBe(true);
        await ageClaim(8 * DAY);
        expect(await capture("B")).toMatchObject({ data: { invoiceStatus: "paid" } });
    });
});

describe("the workspace changes to another PayPal app during an unfinished payment", () => {
    // Orders belong to the app that made them: for another one they do not exist (404).
    const orderApp = new Map<string, string>();
    const useApp = (pp_client_id: string) =>
        mongoose.connection.collection("merchantaccounts").updateOne({ _id: accountId }, { $set: { credentials: { pp_client_id } } });
    beforeEach(async () => {
        orderApp.clear();
        for (const order of ["A", "B"]) orderApp.set(order, "app-1");
        await useApp("app-1");
        vi.spyOn(providerRegistry, "resolve").mockReturnValue(({ merchantAccount }) => {
            const visible = (orderId: string) => orderApp.get(orderId) === merchantAccount.credentials?.pp_client_id;
            const provider: Pick<PaymentProvider, "capturePayment" | "findCapture"> = {
                capturePayment,
                findCapture: async (orderId) => {
                    if (!visible(orderId)) throw new OrderNotFoundError(orderId);
                    return findCapture(orderId);
                },
            };
            return provider as PaymentProvider;
        });
        // The answer never arrives and PayPal cannot be asked at that moment.
        beforeAnswer = () => {
            throw new Error("Request timed out");
        };
        findCapture.mockRejectedValueOnce(new Error("timeout"));
        await capture("A");
        beforeAnswer = () => {};
        capturePayment.mockClear();
        await ageClaim(10 * MINUTE);
    });

    it("'not found' from the new app is no proof: nothing is charged, and the old app still tells", async () => {
        await useApp("app-2");
        orderApp.set("B", "app-2");
        expect(await capture("B")).toMatchObject({ err: true, message: expect.stringContaining("could not confirm") });
        expect(capturePayment).not.toHaveBeenCalled();

        await useApp("app-1");
        expect(await capture("B")).toMatchObject({ err: true, message: expect.stringContaining("not charged again") });
        expect((await readInvoice()).status).toBe("paid");
    });

    it("the same for a capture of version 1.0.0, which does not name its app", async () => {
        await Invoice.collection.updateOne({ _id: invoiceId }, { $unset: { "captureClaim.providerApp": "" } });
        await useApp("app-2");
        orderApp.set("B", "app-2");
        expect(await capture("B")).toMatchObject({ err: true, message: expect.stringContaining("could not confirm") });
        expect(capturePayment).not.toHaveBeenCalled();
    });

    it("the same app no longer knows the order: PayPal dropped it uncaptured, so the next one is charged", async () => {
        orderApp.delete("A");
        captured.clear();
        expect(await capture("B")).toMatchObject({ data: { invoiceStatus: "paid" } });
    });

    it("the old app never comes back: not blocked for ever", async () => {
        await useApp("app-2");
        orderApp.set("B", "app-2");
        await ageClaim(8 * DAY);
        expect(await capture("B")).toMatchObject({ data: { invoiceStatus: "paid" } });
    });

    it("the app's id is not stored in the clear", async () => {
        await capture("B");
        const stored = JSON.stringify([await readInvoice(), await Transactions.find().lean()]);
        expect(stored).not.toContain("app-1");
        expect((await Transactions.findOne().lean())?.meta).toMatchObject({ providerApp: expect.stringMatching(/^[0-9a-f]{16}$/) });
    });
});

describe("no clear answer from PayPal", () => {
    it("the answer is lost but the money moved: found at once and recorded", async () => {
        beforeAnswer = () => {
            throw new Error("Request timed out");
        };
        expect(await capture("A")).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(await Transactions.countDocuments()).toBe(1);
    });

    it("a payment refunded before it was recorded: says so and lets the payer start again", async () => {
        beforeAnswer = (orderId) => {
            captured.set(orderId, { captureId: `CAP-${orderId}`, status: "refunded", amount: 57, currency: "USD" });
            throw new Error("Request timed out");
        };
        expect(await capture("A")).toMatchObject({ err: true, message: expect.stringContaining("refunded"), data: { retry: "new_order" } });
        expect(await CheckoutSession.findOne({ providerSessionId: "A" }).lean()).toMatchObject({ status: "canceled" });
    });

    it("nothing can be found out: the invoice stays closed until it can", async () => {
        beforeAnswer = () => {
            throw new Error("Request timed out");
        };
        findCapture.mockRejectedValueOnce(new Error("timeout"));
        expect(await capture("A")).toMatchObject({ err: true, message: expect.stringContaining("could not confirm") });
        expect((await capture("B")).message).toContain("being processed");

        await ageClaim(10 * MINUTE);
        expect((await capture("B")).err).toBe(true);
        expect((await readInvoice()).status).toBe("paid");
        expect(moneyTaken()).toBe(1);
    });

    it("a refusal moves no money and leaves the invoice open at once", async () => {
        capturePayment.mockRejectedValueOnce(new CaptureRejectedError("INSTRUMENT_DECLINED", true));
        expect(await capture("A")).toMatchObject({ err: true, message: expect.stringContaining("not completed") });
        expect(await capture("A")).toMatchObject({ data: { invoiceStatus: "paid" } });
        expect(moneyTaken()).toBe(1);
    });
});
