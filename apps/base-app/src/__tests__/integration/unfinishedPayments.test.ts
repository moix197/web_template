/**
 * The job that finds payments nobody told us the end of. Real MongoDB and
 * models; a stand-in for PayPal that knows, per app, what became of each order.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type Types } from "mongoose";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { checkUnfinishedPayments, OrderNotFoundError, providerAppOf, providerRegistry, type CaptureResponse, type PaymentProvider } from "@moix197/payments/server";
import Invoice from "@/data/models/Invoice.model";
import Transactions from "@/data/models/Transactions.model";
import { basicModels } from "@/data/models/models";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const newId = () => new mongoose.Types.ObjectId();

/** What PayPal knows, by order; `app` names the client id the order belongs to. */
const orders = new Map<string, { app: string; capture: CaptureResponse | null }>();
const asked: string[] = [];
/** Everything else a provider can do: calling any of it is a failure. */
const forbidden = vi.fn();
let failFor: (app: string) => boolean = () => false;
let whileAsking: () => Promise<unknown> = async () => {};

let db: TestDbHandle;
let seq = 0;

const run = (now?: Date) => checkUnfinishedPayments({ getDataFromDb, addItemToDb, updateItemFromDb, models: basicModels }, now);
const later = (ms: number) => new Date(Date.now() + ms);

async function addWorkspace(app = `app-${(seq += 1)}`) {
    const [tenantId, accountId] = [newId(), newId()];
    await mongoose.connection.collection("merchantaccounts").insertOne({
        _id: accountId, tenantId, provider: "paypal", status: "connected", credentials: { pp_client_id: app },
    });
    return { tenantId, accountId, app };
}
type Workspace = Awaited<ReturnType<typeof addWorkspace>>;

const addInvoice = ({ tenantId }: Workspace, fields: Record<string, unknown> = {}) =>
    Invoice.create({
        tenantId, kind: "one_time", parentModel: "Plan", parent_id: newId(), payerCustomerId: newId(), billToName: "Payer",
        billToEmail: "payer@example.com", provider: "paypal", amountDue: 57, currency: "USD", status: "pending", ...fields,
    });

const known = (status: CaptureResponse["status"], orderId: string): CaptureResponse => ({ captureId: `CAP-${orderId}`, status, amount: 57, currency: "USD" });

const appOf = ({ app, accountId, tenantId }: Workspace) => providerAppOf({ _id: accountId, tenantId, provider: "paypal", credentials: { pp_client_id: app } });

/** An invoice whose capture of `orderId` died `age` ago; `end`: what PayPal says (null: never captured). */
async function addDeadCapture(ws: Workspace, orderId: string, end: CaptureResponse["status"] | null, age = 10 * MINUTE, status = "pending") {
    orders.set(orderId, { app: ws.app, capture: end && known(end, orderId) });
    const claim = { token: `t-${orderId}`, claimedAt: new Date(Date.now() - age), orderId, provider: "paypal", merchantAccountId: ws.accountId, providerApp: appOf(ws) };
    return (await addInvoice(ws, { captureClaim: claim, status }))._id;
}

async function addPending(ws: Workspace, invoiceId: Types.ObjectId, orderId: string, end: CaptureResponse["status"]) {
    orders.set(orderId, { app: ws.app, capture: known(end, orderId) });
    await Transactions.create({
        tenantId: ws.tenantId, invoiceId, transactionId: `CAP-${orderId}`, status: "pending", amount: 57, currency: "USD", provider: "paypal",
        payerCustomerId: newId(), payerEmail: "payer@example.com", meta: { source: "capture", orderId, merchantAccountId: String(ws.accountId) },
    });
}
const invoice = (id: Types.ObjectId) => Invoice.findById(id).lean();
const payment = (orderId: string) => Transactions.findOne({ transactionId: `CAP-${orderId}` }).lean();

beforeAll(async () => {
    db = await setupTestDb();
    await Promise.all([Invoice.init(), Transactions.init()]);
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    orders.clear();
    asked.length = 0;
    forbidden.mockClear();
    failFor = () => false;
    whileAsking = async () => {};
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(providerRegistry, "resolve").mockReturnValue(({ merchantAccount }) => {
        const app = merchantAccount.credentials?.pp_client_id ?? "";
        const findCapture = async (orderId: string) => {
            asked.push(orderId);
            await whileAsking();
            if (failFor(app)) throw new Error("503 from PayPal");
            const order = orders.get(orderId);
            if (order?.app !== app) throw new OrderNotFoundError(orderId);
            return order.capture;
        };
        return new Proxy({} as PaymentProvider, { get: (_target, name) => (name === "findCapture" ? findCapture : name === "then" ? undefined : forbidden) });
    });
});
afterEach(() => {
    expect(forbidden).not.toHaveBeenCalled();
    vi.restoreAllMocks();
});

describe("a capture that was started and never answered", () => {
    it("the money had moved: recorded once, however often the job runs", async () => {
        const id = await addDeadCapture(await addWorkspace(), "A", "paid");
        expect(await run()).toMatchObject({ recorded: 1 });
        await run(later(DAY));

        expect(await invoice(id)).toMatchObject({ status: "paid" });
        expect((await invoice(id))?.captureClaim).toBeUndefined();
        expect(await Transactions.find().lean()).toEqual([expect.objectContaining({ transactionId: "CAP-A", status: "paid" })]);
        expect(asked).toEqual(["A"]);
    });

    it("no money had moved: the invoice is open again", async () => {
        const id = await addDeadCapture(await addWorkspace(), "A", null);
        await run();
        expect(await invoice(id)).toMatchObject({ status: "pending" });
        expect((await invoice(id))?.captureClaim).toBeUndefined();
        expect(await Transactions.countDocuments()).toBe(0);
    });

    it("one of version 1.0.0, which does not name its PayPal app: \"not found\" may come from another app, so it is kept", async () => {
        const id = await addDeadCapture(await addWorkspace(), "A", null);
        orders.set("A", { app: "earlier-app", capture: null });
        await Invoice.updateOne({ _id: id }, { $unset: { "captureClaim.providerApp": "" } });
        expect(await run()).toMatchObject({ released: 0 });
        expect((await invoice(id))?.captureClaim?.token).toBe("t-A");
    });

    it("one that may still be running is left alone", async () => {
        const id = await addDeadCapture(await addWorkspace(), "A", "paid", MINUTE);
        await run();
        expect(asked).toEqual([]);
        expect((await invoice(id))?.captureClaim?.token).toBe("t-A");
    });

    it("a new attempt that took over meanwhile keeps its lock", async () => {
        const id = await addDeadCapture(await addWorkspace(), "A", null);
        const taken = { token: "new", claimedAt: new Date(), orderId: "B", provider: "paypal", merchantAccountId: newId() };
        whileAsking = () => Invoice.updateOne({ _id: id }, { $set: { captureClaim: taken } });
        await run();
        expect((await invoice(id))?.captureClaim?.token).toBe("new");
    });

    it("the invoice was cancelled meanwhile, the money is still recorded", async () => {
        const id = await addDeadCapture(await addWorkspace(), "A", "paid", 10 * MINUTE, "void");
        await run();
        expect(await payment("A")).toMatchObject({ status: "paid", invoiceId: id });
    });
});

describe("a payment that was pending", () => {
    it("every pending payment of an invoice is settled, not only the newest", async () => {
        const ws = await addWorkspace();
        const { _id } = await addInvoice(ws);
        await addPending(ws, _id, "A", "failed");
        await addPending(ws, _id, "B", "paid");
        await addPending(ws, _id, "C", "failed");
        await run();
        expect([(await payment("A"))?.status, (await payment("B"))?.status, (await payment("C"))?.status]).toEqual(["failed", "paid", "failed"]);
        expect(await invoice(_id)).toMatchObject({ status: "paid" });
    });

    it("the app stops between the two records: the next run finishes it", async () => {
        const ws = await addWorkspace();
        const { _id } = await addInvoice(ws);
        await addPending(ws, _id, "A", "paid");
        for (let at = 2; at <= 4; at += 1) {
            let writes = 0;
            const stopping: typeof updateItemFromDb = async (args) => {
                writes += 1;
                if (writes >= at) throw new Error("the app stopped");
                return updateItemFromDb(args);
            };
            await checkUnfinishedPayments({ getDataFromDb, addItemToDb, updateItemFromDb: stopping, models: basicModels }, later(at * DAY));
        }
        await run(later(10 * DAY));
        expect(await payment("A")).toMatchObject({ status: "paid" });
        expect(await invoice(_id)).toMatchObject({ status: "paid" });
    });

    it("workspaces with their own PayPal app: each is asked with its own account", async () => {
        const [one, two] = [await addWorkspace(), await addWorkspace()];
        const [a, b] = [(await addInvoice(one))._id, (await addInvoice(two))._id];
        await addPending(one, a, "A", "paid");
        await addPending(two, b, "B", "paid");
        await run();
        expect(await invoice(a)).toMatchObject({ status: "paid" });
        expect(await invoice(b)).toMatchObject({ status: "paid" });
    });

    it("still pending: asked again after 15 minutes, then less and less often, at least once a day", async () => {
        const ws = await addWorkspace();
        await addPending(ws, (await addInvoice(ws))._id, "A", "pending");
        const start = Date.now();
        const gaps: number[] = [];
        let last = start;
        for (let at = start; at < start + 5 * DAY; at += 15 * MINUTE) {
            const before = asked.length;
            await run(new Date(at));
            if (asked.length > before) {
                gaps.push(Math.round((at - last) / MINUTE));
                last = at;
            }
        }
        expect(gaps.slice(0, 5)).toEqual([0, 15, 30, 60, 120]);
        expect(Math.max(...gaps)).toBe(24 * 60);
        expect(await payment("A")).toMatchObject({ status: "pending" });
    });

    it("the account now belongs to another app: nothing is concluded", async () => {
        const ws = await addWorkspace();
        const { _id } = await addInvoice(ws);
        await addPending(ws, _id, "A", "paid");
        await Transactions.updateOne({ transactionId: "CAP-A" }, { $set: { "meta.providerApp": "0123456789abcdef" } });
        await run();
        expect(asked).toEqual([]);
        expect(await payment("A")).toMatchObject({ status: "pending" });
    });
});

describe("light and safe", () => {
    it("a broken account with many payments does not hold up the others", async () => {
        const [broken, fine] = [await addWorkspace("broken"), await addWorkspace()];
        failFor = (app) => app === "broken";
        for (let i = 0; i < 25; i += 1) await addDeadCapture(broken, `X${i}`, "paid", DAY);
        const id = await addDeadCapture(fine, "A", "paid");
        await run();
        await run(later(MINUTE));
        expect(await invoice(id)).toMatchObject({ status: "paid" });
    });

    it("nothing unfinished: two indexed reads, no write and no call", async () => {
        const ws = await addWorkspace();
        await addInvoice(ws);
        const [read, write] = [vi.fn(getDataFromDb), vi.fn(updateItemFromDb)];
        const deps = { getDataFromDb: read as typeof getDataFromDb, addItemToDb, updateItemFromDb: write, models: basicModels };
        expect(await checkUnfinishedPayments(deps)).toEqual({ checked: 0, recorded: 0, released: 0, failed: 0, unanswered: [] });
        expect(read).toHaveBeenCalledTimes(2);
        expect(write).not.toHaveBeenCalled();
        expect(asked).toEqual([]);

        const models = { invoices: Invoice.collection, transactions: Transactions.collection } as const;
        for (const [query] of read.mock.calls) {
            const { category, data, sort } = query as { category: keyof typeof models; data: Record<string, unknown>; sort: Record<string, 1> };
            const plan = JSON.stringify((await models[category].find(data).sort(sort).explain("queryPlanner")).queryPlanner.winningPlan);
            expect(plan).toContain("IXSCAN");
            expect(plan).not.toContain("COLLSCAN");
            expect(plan).not.toContain('"SORT"');
        }
    });

    it("two app instances at once: every payment is asked about once and recorded once", async () => {
        const ws = await addWorkspace();
        for (const order of ["A", "B", "C", "D"]) await addDeadCapture(ws, order, "paid");
        const results = await Promise.all([run(), run()]);
        expect([...asked].sort()).toEqual(["A", "B", "C", "D"]);
        expect(results[0].recorded + results[1].recorded).toBe(4);
        expect(await Transactions.countDocuments({ status: "paid" })).toBe(4);
    });

    it("after an error of the provider the account rests until the next run, others go on", async () => {
        const [broken, fine] = [await addWorkspace("broken"), await addWorkspace()];
        const first = await addDeadCapture(broken, "A", "paid", 30 * MINUTE);
        await addDeadCapture(broken, "B", "paid", 20 * MINUTE);
        const other = await addDeadCapture(fine, "C", "paid");
        failFor = (app) => app === "broken";
        expect(await run()).toMatchObject({ recorded: 1, failed: 1 });
        expect(asked).toEqual(["A", "C"]);
        expect(await invoice(other)).toMatchObject({ status: "paid" });
        expect((await invoice(first))?.captureClaim?.token).toBe("t-A");

        failFor = () => false;
        await run(later(20 * MINUTE));
        expect(await Transactions.countDocuments({ status: "paid" })).toBe(3);
    });

    it("the provider is down: the run stops after three errors", async () => {
        for (let i = 0; i < 6; i += 1) await addDeadCapture(await addWorkspace(), `O${i}`, "paid");
        failFor = () => true;
        expect(await run()).toMatchObject({ failed: 3, recorded: 0 });
        expect(asked).toHaveLength(3);
    });

    it("small batches; payments that can never be asked about do not hold up the others", async () => {
        const gone = await addWorkspace();
        await mongoose.connection.collection("merchantaccounts").deleteMany({ tenantId: gone.tenantId });
        for (let i = 0; i < 25; i += 1) await addDeadCapture(gone, `G${i}`, "paid", DAY);
        const id = await addDeadCapture(await addWorkspace(), "A", "paid");
        await run();
        expect(asked).toEqual([]);
        await run(later(MINUTE));
        expect(await invoice(id)).toMatchObject({ status: "paid" });
    });
});
