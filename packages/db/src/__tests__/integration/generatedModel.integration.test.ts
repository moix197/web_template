/**
 * Real-Mongo proof for the tenant-scoped model generator (plan
 * `generated-models` Phase 1, Invariant row 5): two inline configs are
 * created and read per tenant through the db CRUD helpers, `seqId` counts
 * per tenant, a write without `tenantId` is rejected, and the compound
 * indexes materialize. `@moix197/db` cannot import the app, so the configs
 * and the counter model are inline.
 */
import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import mongoose, { Schema, Types, type Model } from "mongoose";
import type { CategoryConfig } from "@moix197/helpers";
import {
    setupTestDb,
    teardownTestDb,
    verifyCompoundIndex,
    type TestDbHandle,
} from "@moix197/test-utils/db";

// setupTestDb already connected mongoose; skip the env-based connection.
vi.mock("../../../utils/connection", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));

import { buildGeneratedModels } from "../../../utils/generatedModel";
import { findDocuments, insertDocument, updateDocument } from "../../../utils/crud";
import type { CounterModel } from "../../../utils/seqId";

const TENANT_A = new Types.ObjectId("64b000000000000000000001");
const TENANT_B = new Types.ObjectId("64b000000000000000000002");

const counterSchema = new Schema({
    tenantId: { type: Schema.Types.ObjectId, required: true },
    category: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
});
counterSchema.index({ tenantId: 1, category: 1 }, { unique: true });
const Counter = mongoose.models.GenIntCounter ?? mongoose.model("GenIntCounter", counterSchema, "genIntCounters");

const genPatients: CategoryConfig = {
    data: { name: "genPatients", singularName: "Patient", pluralName: "Patients" },
    forms: {
        create: {
            values: [
                { name: "name", type: "text", validation: "text" },
                { name: "birthDate", type: "date", validation: "date" },
                { name: "status", type: "select", validation: "text", options: [{ value: "active", name: "Active" }] },
            ],
        },
        read: { values: [{ name: "name" }, { name: "seqId" }] },
    },
};

/** Core builds this one from fields the app writes. */
const genStays: CategoryConfig = {
    data: { name: "genStays", singularName: "Stay", pluralName: "Stays" },
    forms: { create: { values: [{ name: "patientId", type: "searchableSelect", validation: "objectId" }, { name: "roomId", type: "searchableSelect", validation: "objectId" }] } },
};
const stayFields = {
    patientId: { type: "ObjectId", required: true },
    roomId: { type: "ObjectId" },
    guests: [{ contactId: { type: "ObjectId" } }],
};

const genVisits: CategoryConfig = {
    data: { name: "genVisits", singularName: "Visit", pluralName: "Visits" },
    forms: {
        create: {
            values: [
                { name: "patientId", type: "searchableSelect", validation: "objectId" },
                { name: "fee", type: "number", validation: "number" },
                { name: "paid", type: "checkbox", validation: "boolean" },
            ],
        },
    },
};

const models = buildGeneratedModels({
    specs: [
        { category: "genPatients", config: genPatients },
        { category: "genVisits", config: genVisits },
        { category: "genStays", config: genStays, model: { fields: stayFields } },
    ],
    existingModels: { counters: Counter },
    counterModel: Counter as unknown as CounterModel,
});
const Patients = models.genPatients;
const Visits = models.genVisits;
const Stays = models.genStays;

type Row = { tenantId: Types.ObjectId; seqId: number; name?: string };

let db: TestDbHandle;

beforeAll(async () => {
    db = await setupTestDb();
    await Promise.all([Patients!.syncIndexes(), Visits!.syncIndexes(), Counter.syncIndexes()]);
});

afterAll(async () => {
    await teardownTestDb(db);
});

describe("generated models against MongoDB", () => {
    it("materializes the tenantId-first compound indexes", async () => {
        await verifyCompoundIndex(Patients as unknown as Model<unknown>, ["tenantId", "seqId"]);
        await verifyCompoundIndex(Patients as unknown as Model<unknown>, ["tenantId", "createdAt"]);
        await verifyCompoundIndex(Visits as unknown as Model<unknown>, ["tenantId", "seqId"]);
        const indexes = (await Patients!.collection.indexes()) as Array<{ name?: string; unique?: boolean }>;
        expect(indexes.find((i) => i.name === "tenantId_1_seqId_1")?.unique).toBe(true);
    });

    it("stores each category in its own collection named by the key", () => {
        expect(Patients!.collection.collectionName).toBe("genPatients");
        expect(Visits!.collection.collectionName).toBe("genVisits");
    });

    it("counts seqId per tenant and reads per tenant through the CRUD helpers", async () => {
        const a1 = await insertDocument<Row>(Patients!, { name: "Ana", tenantId: TENANT_A });
        const a2 = await insertDocument<Row>(Patients!, { name: "Bea", tenantId: TENANT_A });
        const b1 = await insertDocument<Row>(Patients!, { name: "Cid", tenantId: TENANT_B });

        expect([a1.seqId, a2.seqId, b1.seqId]).toEqual([1, 2, 1]);

        const rowsA = await findDocuments<Row>(Patients!, { tenantId: TENANT_A }, { seqId: 1 });
        expect(rowsA).toHaveLength(2);
        expect(rowsA.map((r) => r.name)).toEqual(["Ana", "Bea"]);
        expect(rowsA.every((r) => r.tenantId.equals(TENANT_A))).toBe(true);
    });

    it("keeps seqId counters separate per category", async () => {
        const visit = await insertDocument<Row>(Visits!, { patientId: new Types.ObjectId(), fee: 10, paid: true, tenantId: TENANT_A });
        expect(visit.seqId).toBe(1);
        expect(await findDocuments<Row>(Visits!, { tenantId: TENANT_B })).toHaveLength(0);
    });

    it("rejects an insert without tenantId and leaves the collection unchanged", async () => {
        const before = await Patients!.countDocuments({});
        const countersBefore = await Counter.countDocuments({});

        await expect(insertDocument(Patients!, { name: "No tenant" })).rejects.toThrow(/tenantId/);

        expect(await Patients!.countDocuments({})).toBe(before);
        expect(await Counter.countDocuments({})).toBe(countersBefore);
    });

    it("never stores unknown paths", async () => {
        await insertDocument(Patients!, { name: "Strict", tenantId: TENANT_B, evil: "x" });
        const raw = await Patients!.collection.findOne({ name: "Strict" });
        expect(raw).not.toHaveProperty("evil");
    });

    // A form sends "" for a "pick a record" field nobody filled in.
    describe("an optional record that was not picked", () => {
        const patientId = new Types.ObjectId();

        it("is saved as none, in a model from the form and in one the app writes", async () => {
            expect(await insertDocument(Visits!, { patientId: "", fee: 5, tenantId: TENANT_A })).toMatchObject({ patientId: null, fee: 5 });
            const stay = await insertDocument(Stays!, { patientId, roomId: "", guests: [{ contactId: "" }], tenantId: TENANT_A });
            expect(stay).toMatchObject({ patientId, roomId: null, guests: [{ contactId: null }] });
        });

        it("can be cleared later", async () => {
            const visit = await insertDocument<Row & { _id: Types.ObjectId }>(Visits!, { patientId, tenantId: TENANT_A });
            await updateDocument(Visits!, { _id: visit._id, tenantId: TENANT_A }, { patientId: "" });
            expect(await Visits!.collection.findOne({ _id: visit._id })).toMatchObject({ patientId: null });
        });

        it("is still refused when required, or when it is not an id", async () => {
            await expect(insertDocument(Stays!, { patientId: "", tenantId: TENANT_A })).rejects.toThrow(/patientId/);
            await expect(insertDocument(Visits!, { patientId: "someone", tenantId: TENANT_A })).rejects.toThrow(/patientId/);
        });

        it("searching for an empty id still finds nothing", async () => {
            await expect(findDocuments(Visits!, { tenantId: TENANT_A, patientId: "" })).rejects.toThrow(/patientId/);
        });
    });
});
