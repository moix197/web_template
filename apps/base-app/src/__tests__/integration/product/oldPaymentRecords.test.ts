/** Payment records written before weddings moved to the product folder still load, change and save. */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import mongoose, { type Model } from "mongoose";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import Payment from "@/data/models/Payments.model";
import Subscription from "@/data/models/Subscription.model";
import Invoice from "@/data/models/Invoice.model";

vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");

const id = () => new mongoose.Types.ObjectId();
const tenantId = id();
const dates = { createdAt: new Date("2025-01-01"), updatedAt: new Date("2025-01-01") };

const OLD_RECORDS: [string, object, string, Record<string, unknown>][] = [
    ["payment of a wedding", Payment, "paid", {
        parentModel: "weddings", parent_id: id(), totalAmount: 900, parts: 1, status: "unpaid", discount: 0, notes: "", transactions: [],
    }],
    ["subscription on a project", Subscription, "cancelled", {
        parentModel: "Project", parent_id: id(), ownerType: "customer", planId: id(), planName: "Gold", price: 900, currency: "USD",
        interval: "month", intervalCount: 1, billingAccountCustomerId: id(), status: "active",
    }],
    ["invoice of a project", Invoice, "paid", {
        parentModel: "Project", parent_id: id(), seqId: 7, kind: "one_time", payerCustomerId: id(), billToName: "Ana", billToEmail: "ana@example.com",
        amountDue: 900, discount: 0, currency: "USD", status: "pending", transactions: [], notes: "", meta: {},
    }],
];

let db: TestDbHandle;

beforeAll(async () => {
    db = await setupTestDb();
});
afterAll(async () => {
    await teardownTestDb(db);
});

it.each(OLD_RECORDS)("%s", async (_name, anyModel, newStatus, fields) => {
    const model = anyModel as Model<Record<string, unknown>>;
    const _id = id();
    const stored = { _id, tenantId, ...fields, ...dates };
    // Written past the model, as an older version left it
    await model.collection.insertOne(stored);

    const loaded = await model.findOne({ _id, tenantId }).orFail();
    await loaded.validate();
    loaded.set("status", newStatus);
    await loaded.save();

    const saved = await model.collection.findOne({ _id });
    expect(saved).toMatchObject({ ...stored, status: newStatus, updatedAt: expect.any(Date) });
});
