/** The once-only migration that fills in what older sales of a plan include, against a real MongoDB. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type Types } from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { migrations } from "@/migrations";
import AppliedPlan from "@/data/models/AppliedPlan.model";
import Plan from "@/data/models/Plans.model";

const MIGRATION_ID = "2026-12-24-save-sold-plan-contents";
const newId = () => new mongoose.Types.ObjectId();
const CONTENTS = { interval: "once", features: [{ description: "Pick-up" }], includedInspections: [{ kind: "Brakes", times: 2 }] };

let db: TestDbHandle;
let tenantId: Types.ObjectId;
let planId: Types.ObjectId;

const migrate = () => migrations.find(({ id }) => id === MIGRATION_ID)!.up();
const read = (_id: Types.ObjectId) => AppliedPlan.collection.findOne({ _id });

// Straight to the collection: sales as an earlier version left them.
async function seedSale(overrides: Record<string, unknown> = {}) {
    const _id = newId();
    await AppliedPlan.collection.insertOne({ _id, tenantId, planId, planName: "Gold", totalPrice: 88, updatedAt: new Date(0), ...overrides });
    return _id;
}

beforeAll(async () => {
    db = await setupTestDb();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    tenantId = newId();
    planId = newId();
    await Plan.collection.insertOne({ _id: planId, tenantId, code: "gold", name: "Silver", price: 5, notes: "Costs us 40", ...CONTENTS });
    vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
});

describe(MIGRATION_ID, () => {
    it("copies today's plan, says that the original is unknown, and changes nothing else", async () => {
        const sale = await seedSale();
        const before = await read(sale);
        await migrate();
        expect(await read(sale)).toEqual({ ...before, planContents: { ...CONTENTS, savedAt: expect.any(Date), originalUnknown: true } });
    });

    it("never replaces a copy, and is harmless twice", async () => {
        const kept = { features: [{ description: "As sold" }], savedAt: new Date(1) };
        const has = await seedSale({ planContents: kept });
        const lacks = await seedSale();
        await migrate();
        const once = await read(lacks);
        await Plan.collection.updateOne({ _id: planId }, { $set: { features: [] } });
        await migrate();
        expect((await read(has))!.planContents).toEqual(kept);
        expect(await read(lacks)).toEqual(once);
    });

    it("leaves a sale whose plan is gone, or belongs to another workspace, without a copy", async () => {
        const gone = await seedSale({ planId: newId() });
        const foreign = await seedSale({ tenantId: newId() });
        await migrate();
        for (const sale of [gone, foreign]) expect(await read(sale)).not.toHaveProperty("planContents");
    });
});
