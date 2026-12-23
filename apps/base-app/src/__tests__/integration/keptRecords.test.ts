/**
 * Activity, job history and transaction records against a real MongoDB: every
 * mongoose delete is refused, and so is an update that would blank or move a
 * record, while the payment status changes still work.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type Model, type Types } from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { addItemsWithTransaction, deleteItemFromDb, updateItemFromDb } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";

const id = () => new mongoose.Types.ObjectId();
const tenantId = id();

const RECORDS: Record<string, () => Record<string, unknown>> = {
    userActivity: () => ({ tenantId, category: "tasks", action: "create", source: "server" }),
    queueJobHistory: () => ({ tenantId, jobId: String(id()), queueName: "email", status: "failed", error: "boom" }),
    transactions: () => ({
        tenantId,
        status: "pending",
        transactionId: String(id()),
        amount: 10,
        invoiceId: id(),
        provider: "paypal",
        payerCustomerId: id(),
        payerEmail: "payer@example.com",
        meta: { a: 1 },
    }),
};
const CATEGORIES = Object.keys(RECORDS);
const DELETE_REFUSED = { statusCode: 403, translationKey: "errors.deleteNotAllowed" };
const CHANGE_REFUSED = { statusCode: 403, translationKey: "errors.recordChangeNotAllowed" };

let db: TestDbHandle;

function modelOf(category: string): Model<{ _id: Types.ObjectId } & Record<string, unknown>> {
    return Reflect.get(basicModels, category);
}

async function store(category: string) {
    return modelOf(category).create(RECORDS[category]!());
}

beforeAll(async () => {
    db = await setupTestDb();
});

afterAll(async () => {
    await teardownTestDb(db);
});

beforeEach(async () => {
    await clearCollections();
    vi.spyOn(console, "error").mockImplementation(() => {});
});

describe.each(CATEGORIES)("%s", (category) => {
    it("survives every way to delete or replace it", async () => {
        const doc = await store(category);
        const model = modelOf(category);
        const filter = { _id: doc._id };

        await expect(model.deleteOne(filter)).rejects.toMatchObject(DELETE_REFUSED);
        await expect(model.deleteMany({ tenantId })).rejects.toMatchObject(DELETE_REFUSED);
        await expect(model.findOneAndDelete(filter)).rejects.toMatchObject(DELETE_REFUSED);
        await expect(model.findByIdAndDelete(doc._id)).rejects.toMatchObject(DELETE_REFUSED);
        await expect(model.replaceOne(filter, RECORDS[category]!())).rejects.toMatchObject(DELETE_REFUSED);
        await expect(model.findOneAndReplace(filter, RECORDS[category]!())).rejects.toMatchObject(DELETE_REFUSED);
        await expect(doc.deleteOne()).rejects.toMatchObject(DELETE_REFUSED);
        await expect(model.bulkWrite([{ deleteMany: { filter: { tenantId } } }])).rejects.toMatchObject(DELETE_REFUSED);

        expect(await model.countDocuments(filter)).toBe(1);
    });

    it("survives the data layer's single and cascade deletes", async () => {
        const doc = await store(category);
        const filter = { _id: doc._id, tenantId };

        await expect(
            deleteItemFromDb({ category, id: String(doc._id), filterValues: { tenantId }, models: basicModels }),
        ).rejects.toThrow();
        await expect(
            addItemsWithTransaction({ operations: [{ type: "delete", category, filter }], models: basicModels }),
        ).rejects.toThrow("can't be deleted");

        expect(await modelOf(category).countDocuments(filter)).toBe(1);
    });

    it("can't be moved to another workspace or have its fields removed", async () => {
        const doc = await store(category);
        const model = modelOf(category);
        const filter = { _id: doc._id };

        await expect(model.updateOne(filter, { $set: { tenantId: id() } })).rejects.toMatchObject(CHANGE_REFUSED);
        await expect(model.updateMany(filter, { tenantId: id() })).rejects.toMatchObject(CHANGE_REFUSED);
        await expect(model.findOneAndUpdate(filter, { $unset: { createdAt: 1 } })).rejects.toMatchObject(CHANGE_REFUSED);
        await expect(
            model.updateOne(filter, [{ $unset: ["createdAt"] }], { updatePipeline: true }),
        ).rejects.toMatchObject(CHANGE_REFUSED);
        await expect(
            model.bulkWrite([{ updateOne: { filter, update: { $set: { tenantId: id() } } } }]),
        ).rejects.toMatchObject(CHANGE_REFUSED);
        doc.set("tenantId", id());
        await expect(doc.save()).rejects.toMatchObject(CHANGE_REFUSED);

        const stored = await model.collection.findOne(filter);
        expect(String(stored?.tenantId)).toBe(String(tenantId));
        expect(stored?.createdAt).toBeInstanceOf(Date);
    });
});

describe("write-once records", () => {
    it.each(["userActivity", "queueJobHistory"])("%s refuses any later update", async (category) => {
        const doc = await store(category);
        await expect(
            modelOf(category).updateOne({ _id: doc._id }, { $set: { durationMs: 1 } }),
        ).rejects.toMatchObject(CHANGE_REFUSED);
    });
});

describe("transactions", () => {
    it("still take the status, amount and refund updates of the payment webhooks", async () => {
        const doc = await store("transactions");
        const write = (args: { data: Record<string, unknown>; customUpdateField?: Record<string, unknown> }) =>
            updateItemFromDb({
                category: "transactions",
                id: String(doc._id),
                filterValues: { tenantId: String(tenantId) },
                models: basicModels,
                ...args,
            });

        await write({ data: { status: "paid", amount: 12, currency: "USD", meta: { b: 2 } } });
        await write({
            data: {},
            customUpdateField: { $addToSet: { "meta.partialRefunds": { id: "r1" } }, $set: { "meta.refundedTotal": 3 } },
        });
        await write({ data: { status: "refunded", meta: { c: 3 } } });

        expect(await modelOf("transactions").findById(doc._id).lean()).toMatchObject({ status: "refunded", amount: 12 });
    });
});
