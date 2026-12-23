/**
 * System bootstrap against a real MongoDB (mongodb-memory-server) and the
 * real unique indexes: concurrent first boots converge on one system set,
 * owner promotion by normalised email, and legacy mode never writes.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import mongoose from "mongoose";
// Not declared in base-app's package.json: the lockfile was frozen for this
// change (follow-up: add "@moix197/test-utils": "*" to devDependencies).
// Harmless meanwhile: it is source-imported via the "@moix197/" alias, has no
// build step, and no turbo task depends on it.
import { setupTestDb, teardownTestDb, clearCollections, type TestDbHandle } from "@moix197/test-utils/src/db";
import { resetResolvedSystemIds } from "@moix197/db/server";
import { createDefaultSystemBootstrapDeps, runSystemBootstrap } from "@/lib/systemBootstrap";

type Env = Record<string, string | undefined>;

let db: TestDbHandle;

function bootstrap(env: Env) {
    return runSystemBootstrap(createDefaultSystemBootstrapDeps({ DB_NAME: "test", ...env }));
}

function collection(name: string) {
    return mongoose.connection.collection(name);
}

/** Every document of every collection, in a stable order. */
async function snapshotDatabase(): Promise<Record<string, unknown[]>> {
    const collections = await mongoose.connection.db!.collections();
    const entries = await Promise.all(
        collections.map(async (c) => [c.collectionName, await c.find({}).sort({ _id: 1 }).toArray()] as const),
    );
    return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
}

async function countSystemSet() {
    return {
        systemTenants: await collection("tenants").countDocuments({ isSystem: true }),
        owners: await collection("users").countDocuments({ role: "owner" }),
        ownerMemberships: await collection("usertenants").countDocuments({ role: "owner" }),
        free: await collection("plans").countDocuments({ ownerType: "system", code: "FREE" }),
        premium: await collection("plans").countDocuments({ ownerType: "system", code: "PREMIUMT" }),
    };
}

const ONE_OF_EACH = { systemTenants: 1, owners: 1, ownerMemberships: 1, free: 1, premium: 1 };

beforeAll(async () => {
    db = await setupTestDb();
});

afterAll(async () => {
    vi.useRealTimers();
    await teardownTestDb(db);
});

beforeEach(async () => {
    await clearCollections();
    resetResolvedSystemIds();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("system bootstrap (auto mode)", () => {
    it("row 1: 8 parallel first boots create exactly one system set and agree on the ids", async () => {
        const results = await Promise.all(Array.from({ length: 8 }, () => bootstrap({ SYSTEM_OWNER_EMAIL: "a@x.com" })));

        expect(await countSystemSet()).toEqual(ONE_OF_EACH);
        expect(new Set(results.map((r) => `${r.tenantId}:${r.defaultPlanId}`)).size).toBe(1);
        const membership = await collection("usertenants").findOne({ role: "owner" });
        expect(membership).toEqual(expect.objectContaining({ status: "active" }));
        expect(String(membership?.tenantId)).toBe(results[0]!.tenantId);
        // Counter index awaited before the plans' seqId upserts: one counter, distinct seqIds
        expect(await collection("counters").countDocuments({ category: "plans" })).toBe(1);
        const seqIds = (await collection("plans").find({ ownerType: "system" }).toArray()).map((p) => p.seqId);
        expect(new Set(seqIds).size).toBe(2);
    });

    it("an existing non-owner system membership is left unchanged and warned about", async () => {
        const { tenantId } = await bootstrap({ SYSTEM_OWNER_EMAIL: "a@x.com" });
        await collection("usertenants").deleteMany({});
        const { insertedId: userId } = await collection("users").insertOne({
            account: "b@x.com", name: "b", role: "user", accountType: "email",
        });
        await collection("usertenants").insertOne({
            userId, tenantId: new mongoose.Types.ObjectId(tenantId), role: "admin", status: "active",
        });
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        await bootstrap({ SYSTEM_OWNER_EMAIL: "b@x.com" });

        expect(await collection("usertenants").findOne({ userId })).toEqual(expect.objectContaining({ role: "admin" }));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("not an active owner membership"));
    });

    it("a second run on a bootstrapped database writes nothing", async () => {
        await bootstrap({ SYSTEM_OWNER_EMAIL: "a@x.com" });
        const before = await snapshotDatabase();

        await bootstrap({ SYSTEM_OWNER_EMAIL: "a@x.com" });

        expect(await snapshotDatabase()).toEqual(before);
    });

    it("row 2: an existing user is promoted (env trimmed and lowercased), no new user", async () => {
        const { insertedId } = await collection("users").insertOne({
            account: "a@x.com", name: "a", role: "user", accountType: "email",
        });

        await bootstrap({ SYSTEM_OWNER_EMAIL: "  A@X.com " });

        expect(await collection("users").countDocuments()).toBe(1);
        expect(await collection("users").findOne({ _id: insertedId })).toEqual(expect.objectContaining({ role: "owner" }));
        expect(await countSystemSet()).toEqual(ONE_OF_EACH);
    });

    it("row 3: a single legacy mixed-case row is adopted and promoted", async () => {
        const { insertedId } = await collection("users").insertOne({
            account: "A@x.com", name: "a", role: "user", accountType: "email",
        });

        await bootstrap({ SYSTEM_OWNER_EMAIL: "a@x.com" });

        expect(await collection("users").countDocuments()).toBe(1);
        expect(await collection("users").findOne({ _id: insertedId })).toEqual(
            expect.objectContaining({ account: "a@x.com", role: "owner" }),
        );
    });
});

describe("system bootstrap (legacy mode: SYSTEM_TENANT_ID set)", () => {
    async function populatedDatabase() {
        const ids = await bootstrap({ SYSTEM_OWNER_EMAIL: "a@x.com" });
        await collection("users").insertOne({ account: "other@x.com", name: "o", role: "user", accountType: "email" });
        resetResolvedSystemIds();
        return ids;
    }

    it("row 7: a valid SYSTEM_TENANT_ID leaves every document unchanged", async () => {
        const { tenantId, defaultPlanId } = await populatedDatabase();
        const before = await snapshotDatabase();

        const ids = await bootstrap({ SYSTEM_TENANT_ID: tenantId, SYSTEM_OWNER_EMAIL: "changed@x.com" });

        expect(ids).toEqual({ tenantId, defaultPlanId });
        expect(await snapshotDatabase()).toEqual(before);
    });

    it("row 8: a SYSTEM_TENANT_ID not in the database throws and creates no second system tenant", async () => {
        await populatedDatabase();
        const before = await snapshotDatabase();
        const unknownId = new mongoose.Types.ObjectId().toString();

        await expect(bootstrap({ SYSTEM_TENANT_ID: unknownId, SYSTEM_OWNER_EMAIL: "a@x.com" })).rejects.toThrow(
            "is not a system tenant",
        );
        expect(await snapshotDatabase()).toEqual(before);
    });

    it("row 9: a SYSTEM_DEFAULT_PLAN_ID not in the database throws and writes nothing", async () => {
        const { tenantId } = await populatedDatabase();
        const before = await snapshotDatabase();

        await expect(
            bootstrap({
                SYSTEM_TENANT_ID: tenantId,
                SYSTEM_DEFAULT_PLAN_ID: new mongoose.Types.ObjectId().toString(),
            }),
        ).rejects.toThrow("is not a system plan");
        expect(await snapshotDatabase()).toEqual(before);
    });
});
