/**
 * Real-Mongo proof (plan `mongoose-9` Phase 4) that tenant scoping and
 * ObjectId identity survive the move to Mongoose 9 / MongoDB driver 7. Written
 * green on Mongoose 8 first, then re-run after the bump (green-green).
 */
import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from "vitest";
import mongoose, { Schema, Types } from "mongoose";
import { ObjectId } from "mongodb";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/db";

// setupTestDb already connected mongoose; skip the env-based connection.
vi.mock("../../../utils/connection", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));

import { addItemToDb, updateItemFromDb, updateManyInDb } from "../../../server/crud";

const TENANT_A = new Types.ObjectId("64b0000000000000000000a1");
const TENANT_B = new Types.ObjectId("64b0000000000000000000b2");

const Item =
    mongoose.models.Driver7Item ??
    mongoose.model(
        "Driver7Item",
        new Schema({
            tenantId: { type: Schema.Types.ObjectId, required: true },
            status: { type: String, required: true },
        }).index({ tenantId: 1, status: 1 }),
        "driver7Items",
    );

const models = { driver7Items: Item };

type ItemDoc = { _id: Types.ObjectId; tenantId: Types.ObjectId; status: string };

let db: TestDbHandle;

beforeAll(async () => {
    db = await setupTestDb();
    await Item.syncIndexes();
});

afterAll(async () => {
    await teardownTestDb(db);
});

beforeEach(async () => {
    await Item.deleteMany({});
});

async function statusOf(id: Types.ObjectId): Promise<string | undefined> {
    return (await Item.findById(id).lean<ItemDoc>())?.status;
}

async function seedBothTenants(): Promise<{ a: ItemDoc; b: ItemDoc }> {
    const a = await addItemToDb<ItemDoc>({
        category: "driver7Items",
        data: { tenantId: TENANT_A, status: "x" },
        models,
    });
    const b = await addItemToDb<ItemDoc>({
        category: "driver7Items",
        data: { tenantId: TENANT_B, status: "x" },
        models,
    });
    return { a, b };
}

describe("tenant-scoped writes on the real driver", () => {
    it("addItemToDb persists the tenantId as an ObjectId", async () => {
        const { a } = await seedBothTenants();
        const stored = await Item.findById(a._id).lean<ItemDoc>();
        expect(stored?.tenantId).toBeInstanceOf(Types.ObjectId);
        expect(stored?.tenantId.equals(TENANT_A)).toBe(true);
    });

    it("updateManyInDb scoped to tenant A leaves tenant B untouched", async () => {
        const { a, b } = await seedBothTenants();

        await updateManyInDb({
            category: "driver7Items",
            filter: { tenantId: TENANT_A },
            update: { status: "y" },
            models,
        });

        expect(await statusOf(a._id)).toBe("y");
        expect(await statusOf(b._id)).toBe("x");
    });

    it("updateItemFromDb on B's _id with tenant A in the filter leaves B unchanged", async () => {
        const { b } = await seedBothTenants();

        const result = await updateItemFromDb({
            id: String(b._id),
            category: "driver7Items",
            data: { status: "y" },
            filterValues: { tenantId: TENANT_A },
            models,
        });

        expect(result.matchedCount).toBe(0);
        expect(await statusOf(b._id)).toBe("x");
    });
});

describe("single bson copy", () => {
    it("a driver ObjectId is a mongoose ObjectId", () => {
        expect(new ObjectId() instanceof mongoose.Types.ObjectId).toBe(true);
    });

    it("a driver ObjectId round-trips as a query filter", async () => {
        const { a } = await seedBothTenants();
        const found = await Item.findOne({ _id: new ObjectId(String(a._id)), tenantId: TENANT_A }).lean<ItemDoc>();
        expect(found?.status).toBe("x");
    });
});
