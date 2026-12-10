/**
 * Real-Mongo check of the migration runner: claimed once under concurrency,
 * lease ordering, expired-lease reclaim and failed-row rerun.
 */
import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from "vitest";
import { Schema, Types, model, models } from "mongoose";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/db";
import { runPendingMigrations, type Migration } from "../../../utils/migrationRuns";

// Test-local model with the app model's unique index
const TestMigrationRun =
    models.TestMigrationRun ||
    model(
        "TestMigrationRun",
        new Schema({
            tenantId: { type: Types.ObjectId, required: true },
            migrationId: { type: String, required: true },
            status: { type: String, required: true },
            leaseUntil: { type: Date, required: true },
            completedAt: Date,
            error: String,
        }).index({ tenantId: 1, migrationId: 1 }, { unique: true }),
    );

const TENANT_ID = "64b000000000000000000001";
const M1 = "2026-01-01-example";
const M2 = "2026-01-02-second";

let db: TestDbHandle;

function makeMigration(id: string) {
    return { id, up: vi.fn(async () => undefined) } satisfies Migration;
}

function run(migrations: readonly Migration[]) {
    return runPendingMigrations({ tenantId: TENANT_ID, migrations, runModel: TestMigrationRun });
}

function statusOf(migrationId: string) {
    return TestMigrationRun.findOne({ migrationId }).lean<{ status: string; error?: string }>();
}

beforeAll(async () => {
    db = await setupTestDb();
    await TestMigrationRun.syncIndexes();
});

afterAll(async () => {
    await teardownTestDb(db);
});

beforeEach(async () => {
    await TestMigrationRun.deleteMany({});
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("runPendingMigrations against MongoDB", () => {
    it("×8 parallel on a fresh DB: up runs once and the row is completed", async () => {
        const m1 = makeMigration(M1);
        await Promise.all(Array.from({ length: 8 }, () => run([m1])));

        expect(m1.up).toHaveBeenCalledTimes(1);
        expect((await statusOf(M1))?.status).toBe("completed");
        expect(await TestMigrationRun.countDocuments({ migrationId: M1 })).toBe(1);
    });

    it("a second sequential run calls up 0 times", async () => {
        const m1 = makeMigration(M1);
        await run([m1]);
        await run([m1]);
        expect(m1.up).toHaveBeenCalledTimes(1);
    });

    it("m1 running with a live lease: m1 and m2 up are not called", async () => {
        await TestMigrationRun.create({
            tenantId: TENANT_ID,
            migrationId: M1,
            status: "running",
            leaseUntil: new Date(Date.now() + 60_000),
        });
        const m1 = makeMigration(M1);
        const m2 = makeMigration(M2);

        await run([m1, m2]);

        expect(m1.up).not.toHaveBeenCalled();
        expect(m2.up).not.toHaveBeenCalled();
        expect(await TestMigrationRun.countDocuments({ migrationId: M2 })).toBe(0);
    });

    it("m1 running with an expired lease is reclaimed: up once, completed", async () => {
        await TestMigrationRun.create({
            tenantId: TENANT_ID,
            migrationId: M1,
            status: "running",
            leaseUntil: new Date(Date.now() - 1_000),
        });
        const m1 = makeMigration(M1);

        await run([m1]);

        expect(m1.up).toHaveBeenCalledTimes(1);
        expect((await statusOf(M1))?.status).toBe("completed");
    });

    it("a failed row is rerun once and its error is cleared", async () => {
        const failing = { id: M1, up: vi.fn(async () => { throw new Error("boom"); }) } satisfies Migration;
        await expect(run([failing])).rejects.toThrow("boom");
        expect(await statusOf(M1)).toEqual(expect.objectContaining({ status: "failed", error: "boom" }));

        const fixed = makeMigration(M1);
        await run([fixed]);
        await run([fixed]);

        expect(fixed.up).toHaveBeenCalledTimes(1);
        const row = await statusOf(M1);
        expect(row?.status).toBe("completed");
        expect(row?.error).toBeUndefined();
    });
});
