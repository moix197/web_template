/** Product migrations against a real MongoDB, through core's own list, runner and `MigrationRun` model. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import type { ProductMigration, ProductServerSettings } from "@moix197/helpers";
import { setupTestDb, teardownTestDb, clearCollections, type TestDbHandle } from "@moix197/test-utils/src/db";
import { runPendingMigrations } from "@moix197/db/server";
import MigrationRun from "@/data/models/MigrationRun.model";
import { migrations } from "@/migrations";

const ID = "product-2026-02-01-tag-contacts";
const m = vi.hoisted(() => ({ runs: 0, fail: false }));
vi.mock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings: {} }));
vi.mock("@moix197/product/server", () => {
    const tagContacts: ProductMigration = {
        id: "product-2026-02-01-tag-contacts",
        up: async ({ model }) => {
            m.runs += 1;
            await new Promise((resolve) => setTimeout(resolve, 20));
            if (m.fail) throw new Error("boom");
            await model("contacts").collection.updateMany({}, { $inc: { tagged: 1 } });
        },
    };
    return { serverSettings: { migrations: [tagContacts] } satisfies ProductServerSettings };
});

const tenantId = "64b000000000000000000001";
const run = () => runPendingMigrations({ tenantId, migrations, runModel: MigrationRun });
const contacts = () => mongoose.connection.collection("contacts");
const rows = () => MigrationRun.find({}).sort({ _id: 1 }).lean<{ migrationId: string; status: string; completedAt: Date }[]>();

let db: TestDbHandle;
beforeAll(async () => {
    db = await setupTestDb();
    await MigrationRun.syncIndexes();
});
afterAll(async () => teardownTestDb(db));
beforeEach(async () => {
    await clearCollections();
    Object.assign(m, { runs: 0, fail: false });
    await contacts().insertOne({ name: "Ana" });
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("product migrations against MongoDB", () => {
    it("two instances starting together run it once, after every one of core's", async () => {
        await Promise.all([run(), run()]);
        await run();
        expect(m.runs).toBe(1);
        expect(await contacts().findOne({})).toMatchObject({ tagged: 1 });
        const done = await rows();
        expect(done.map(({ migrationId }) => migrationId)).toEqual(migrations.map(({ id }) => id));
        expect(done.at(-1)).toMatchObject({ migrationId: ID, status: "completed" });
    });

    it("a database that already ran core's runs only the product's", async () => {
        const core = migrations.filter(({ id }) => id !== ID);
        await runPendingMigrations({ tenantId, migrations: core, runModel: MigrationRun });
        const before = await rows();
        const ups = core.map((migration) => vi.spyOn(migration, "up"));
        await run();
        for (const up of ups) expect(up).not.toHaveBeenCalled();
        expect((await rows()).slice(0, -1)).toEqual(before);
        expect(m.runs).toBe(1);
    });

    it("a failed one is reported, tried again at the next start, and then done", async () => {
        m.fail = true;
        await expect(run()).rejects.toThrow("boom");
        m.fail = false;
        await run();
        await run();
        expect(m.runs).toBe(2);
        expect(await contacts().findOne({})).toMatchObject({ tagged: 1 });
    });
});
