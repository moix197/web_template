/**
 * Real-Mongo proof (plan `mongoose-9` Phase 3) that each `findOneAndUpdate`
 * call site in `@moix197/db` returns the same document after the move from
 * the deprecated `new` option to `returnDocument`: post-update for seqId
 * counters and increments, pre-update for `findOneAndUpdateInDb`, and the
 * claim-once contract of `claimRecurringJobRun`.
 */
import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from "vitest";
import mongoose, { Schema, Types } from "mongoose";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/db";

// setupTestDb already connected mongoose; skip the env-based connection.
vi.mock("../../../utils/connection", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));

import { getNextSeqId } from "../../../utils/seqId";
import { claimRecurringJobRun } from "../../../utils/recurringJobRuns";
import { findOneAndUpdateInDb, incrementItemFieldInDb } from "../../../server/crud";

const TENANT = new Types.ObjectId("64b000000000000000000001");

const Counter =
    mongoose.models.RetDocCounter ??
    mongoose.model(
        "RetDocCounter",
        new Schema({
            tenantId: { type: Schema.Types.ObjectId, required: true },
            category: { type: String, required: true },
            seq: { type: Number, required: true, default: 0 },
        }).index({ tenantId: 1, category: 1 }, { unique: true }),
        "retDocCounters",
    );

const RecurringRun =
    mongoose.models.RetDocRecurringRun ??
    mongoose.model(
        "RetDocRecurringRun",
        new Schema({
            tenantId: { type: Schema.Types.ObjectId, required: true },
            key: { type: String, required: true },
            lastRunAt: Date,
        }).index({ tenantId: 1, key: 1 }, { unique: true }),
        "retDocRecurringRuns",
    );

const Item =
    mongoose.models.RetDocItem ??
    mongoose.model(
        "RetDocItem",
        new Schema({
            tenantId: { type: Schema.Types.ObjectId, required: true },
            status: String,
            attempts: { type: Number, default: 0 },
        }).index({ tenantId: 1, status: 1 }),
        "retDocItems",
    );

const models = { retDocItems: Item };

let db: TestDbHandle;

beforeAll(async () => {
    db = await setupTestDb();
    await Promise.all([Counter.syncIndexes(), RecurringRun.syncIndexes(), Item.syncIndexes()]);
});

afterAll(async () => {
    await teardownTestDb(db);
});

beforeEach(async () => {
    await Promise.all([Counter.deleteMany({}), RecurringRun.deleteMany({}), Item.deleteMany({})]);
});

describe("getNextSeqId returns the post-update counter", () => {
    it("continues an existing counter", async () => {
        await Counter.create({ tenantId: TENANT, category: "tasks", seq: 4 });
        await expect(getNextSeqId({ tenantId: TENANT, category: "tasks", counterModel: Counter })).resolves.toBe(5);
    });

    it("starts a missing counter at 1", async () => {
        await expect(getNextSeqId({ tenantId: TENANT, category: "tasks", counterModel: Counter })).resolves.toBe(1);
    });
});

describe("claimRecurringJobRun claims each occurrence once", () => {
    it("claims a new occurrence, refuses a repeat, claims the next one", async () => {
        const claim = (iso: string) =>
            claimRecurringJobRun({ tenantId: TENANT, key: "k", occurrence: new Date(iso), runModel: RecurringRun });

        await expect(claim("2026-01-01T00:00:00Z")).resolves.toBe(true);
        await expect(claim("2026-01-01T00:00:00Z")).resolves.toBe(false);
        await expect(claim("2026-01-02T00:00:00Z")).resolves.toBe(true);
    });
});

describe("crud findOneAndUpdate helpers", () => {
    it("findOneAndUpdateInDb resolves to the pre-update document", async () => {
        const { _id } = await Item.create({ tenantId: TENANT, status: "a" });

        const before = await findOneAndUpdateInDb<{ status: string }>({
            category: "retDocItems",
            filter: { tenantId: TENANT, _id },
            update: { status: "b" },
            models,
        });

        expect(before?.status).toBe("a");
        expect((await Item.findById(_id).lean<{ status: string }>())?.status).toBe("b");
    });

    it("incrementItemFieldInDb resolves to the post-update document", async () => {
        const { _id } = await Item.create({ tenantId: TENANT, attempts: 0 });

        const after = await incrementItemFieldInDb<{ attempts: number }>({
            category: "retDocItems",
            filter: { tenantId: TENANT, _id },
            field: "attempts",
            models,
        });

        expect(after?.attempts).toBe(1);
    });
});
