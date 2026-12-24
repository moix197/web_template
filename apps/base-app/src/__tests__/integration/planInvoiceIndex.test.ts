import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import Invoice from "@/data/models/Invoice.model";
import { planInvoiceIndexMigration } from "@/migrations/planInvoiceIndex";

// Version 1.0.0 allowed one invoice per item and workspace, so only one customer could buy a plan.
const OLD_KEYS = { tenantId: 1, kind: 1, parentModel: 1, parent_id: 1 } as const;
const NAME = "tenantId_1_kind_1_parentModel_1_parent_id_1";
const TENANT = new mongoose.Types.ObjectId();
const ITEM = new mongoose.Types.ObjectId();
const invoices = () => mongoose.connection.collection("invoices");
const migration = planInvoiceIndexMigration(() => Invoice.collection);

let db: TestDbHandle;
let seqId = 0;
const newId = () => new mongoose.Types.ObjectId();
const insert = (fields: Record<string, unknown> = {}) => {
    seqId += 1;
    return invoices().insertOne({ tenantId: TENANT, kind: "one_time", parentModel: "Plan", parent_id: ITEM, payerCustomerId: newId(), seqId, status: "paid", ...fields });
};
const names = async () => (await invoices().indexes()).map(({ name }) => name).sort();

beforeAll(async () => {
    db = await setupTestDb();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    await invoices().dropIndexes();
    await invoices().createIndex(OLD_KEYS, { name: NAME, unique: true, partialFilterExpression: { kind: "one_time" } });
});

describe("one invoice per customer and plan", () => {
    it("replaces the index of 1.0.0, keeps every invoice, and can run again", async () => {
        const payerCustomerId = newId();
        await insert({ payerCustomerId });
        await expect(insert()).rejects.toThrow(/E11000/);

        await migration.up();
        await migration.up();

        await expect(insert()).resolves.toBeTruthy();
        await expect(insert({ payerCustomerId })).rejects.toThrow(/E11000/);
        expect(await invoices().countDocuments()).toBe(2);
        expect((await names()).filter((name) => name?.includes("guard"))).toEqual([]);
        // What the model wants is exactly what is there.
        await expect(Invoice.createIndexes()).resolves.not.toThrow();
        expect(await Invoice.diffIndexes()).toMatchObject({ toCreate: [] });
    });

    it.each(["Appointment", "Repair", "plan"])("a record of the kind %s keeps one invoice, whoever pays", async (parentModel) => {
        await migration.up();
        await insert({ parentModel });
        await expect(insert({ parentModel })).rejects.toThrow(/E11000/);
    });

    it.each(["createIndex", "dropIndex"] as const)("stopped at any %s, the next start finishes it and nothing is ever unprotected", async (step) => {
        const payerCustomerId = newId();
        await insert({ payerCustomerId });
        await insert({ parentModel: "Repair" });
        for (let at = 1; at <= 4; at += 1) {
            let calls = 0;
            const collection = {
                indexes: () => Invoice.collection.indexes(),
                createIndex: Invoice.collection.createIndex.bind(Invoice.collection),
                dropIndex: Invoice.collection.dropIndex.bind(Invoice.collection),
            };
            const real = collection[step] as (...args: unknown[]) => Promise<unknown>;
            Object.assign(collection, { [step]: vi.fn(async (...args: unknown[]) => {
                calls += 1;
                if (calls === at) throw new Error("the app stopped");
                return real(...args);
            }) });
            await planInvoiceIndexMigration(() => collection).up().catch(() => undefined);
            await expect(insert({ payerCustomerId })).rejects.toThrow(/E11000/);
            await expect(insert({ parentModel: "Repair" })).rejects.toThrow(/E11000/);
        }
        await migration.up();
        await expect(insert()).resolves.toBeTruthy();
    });

    it("an app still on 1.0.0 cannot bring the old index back", async () => {
        await migration.up();
        await expect(invoices().createIndex(OLD_KEYS, { name: NAME, unique: true, partialFilterExpression: { kind: "one_time" } })).rejects.toThrow();
        await expect(insert()).resolves.toBeTruthy();
        await expect(insert()).resolves.toBeTruthy();
    });

    it("a new database starts with the final indexes; the migration changes nothing", async () => {
        await invoices().dropIndexes();
        await Invoice.createIndexes();
        const before = await names();
        await migration.up();
        expect(await names()).toEqual(before);
    });
});
