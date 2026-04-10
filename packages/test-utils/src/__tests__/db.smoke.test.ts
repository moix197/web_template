import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose, { Schema } from "mongoose";
import {
    setupTestDb,
    teardownTestDb,
    clearCollections,
    verifyCompoundIndex,
    type TestDbHandle,
} from "../db";

describe("db harness smoke", () => {
    let db: TestDbHandle;

    beforeAll(async () => {
        db = await setupTestDb();
    });

    afterAll(async () => {
        await teardownTestDb(db);
    });

    it("boots, writes a document, and reads it back", async () => {
        const schema = new Schema({
            tenantId: { type: Schema.Types.ObjectId, required: true },
            name: { type: String, required: true },
        });
        const Model = mongoose.model("SmokeDoc", schema);

        const tenantId = new mongoose.Types.ObjectId();
        await Model.create({ tenantId, name: "hello" });

        const found = await Model.findOne({ tenantId }).lean();
        expect(found?.name).toBe("hello");

        await clearCollections();
        const afterClear = await Model.countDocuments();
        expect(afterClear).toBe(0);
    });

    describe("verifyCompoundIndex", () => {
        it("resolves when a matching compound index exists", async () => {
            const schema = new Schema({
                tenantId: { type: Schema.Types.ObjectId, required: true },
                slug: { type: String, required: true },
            });
            schema.index({ tenantId: 1, slug: 1 });
            const Model = mongoose.model("IndexedDoc", schema);
            await Model.init(); // build indexes

            await expect(
                verifyCompoundIndex(Model, ["tenantId", "slug"]),
            ).resolves.toBeUndefined();
        });

        it("throws when the expected compound index is missing", async () => {
            const schema = new Schema({
                tenantId: { type: Schema.Types.ObjectId, required: true },
                name: { type: String },
            });
            const Model = mongoose.model("UnindexedDoc", schema);
            await Model.init();

            await expect(
                verifyCompoundIndex(Model, ["tenantId", "name"]),
            ).rejects.toThrow(/Expected compound index/);
        });

        it("throws when fewer than 2 fields are provided", async () => {
            const schema = new Schema({ tenantId: Schema.Types.ObjectId });
            const Model = mongoose.model("SingleFieldDoc", schema);

            await expect(
                verifyCompoundIndex(Model, ["tenantId"]),
            ).rejects.toThrow(/at least 2 fields/);
        });
    });
});
