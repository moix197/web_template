/**
 * The notification dedup index against a real MongoDB: it covers only
 * notifications that have a key, and a database that already holds the older
 * index (sparse, so it also covered notifications without a key) is moved over once.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { runPendingMigrations } from "@moix197/db/server";
import MigrationRun from "@/data/models/MigrationRun.model";
import Notification from "@/data/models/Notification.model";
import { migrations } from "@/migrations";

const DEDUP_KEYS = { recipientId: 1, deduplicationKey: 1 } as const;
const INDEX_NAME = "recipientId_1_deduplicationKey_1";
const DEDUP_MIGRATION_ID = "2026-12-23-notification-dedup-index";
const tenantId = new mongoose.Types.ObjectId();
const member = new mongoose.Types.ObjectId();

let db: TestDbHandle;
let nextSeqId = 1;

function makeNotification(overrides: Record<string, unknown> = {}) {
    return { tenantId, recipientId: member, title: "Title", message: "Message", seqId: nextSeqId++, ...overrides };
}

async function dedupIndexes() {
    const indexes = await Notification.collection.indexes();
    return indexes.filter(({ key }) => JSON.stringify(key) === JSON.stringify(DEDUP_KEYS));
}

function runMigrations() {
    return runPendingMigrations({ tenantId: tenantId.toString(), migrations, runModel: MigrationRun });
}

async function expectKeyRules() {
    await Notification.create(makeNotification());
    await Notification.create(makeNotification());
    await Notification.create(makeNotification({ deduplicationKey: "draft:1" }));
    await Notification.create(makeNotification({ deduplicationKey: "draft:2" }));
    await expect(Notification.create(makeNotification({ deduplicationKey: "draft:1" }))).rejects.toMatchObject({
        code: 11000,
    });
    const other = new mongoose.Types.ObjectId();
    await Notification.create(makeNotification({ recipientId: other, deduplicationKey: "draft:1" }));
}

beforeAll(async () => {
    db = await setupTestDb();
    await Promise.all([Notification.init(), MigrationRun.init()]);
});

afterAll(async () => {
    await teardownTestDb(db);
});

beforeEach(async () => {
    vi.restoreAllMocks();
    await Notification.collection.deleteMany({});
    await MigrationRun.collection.deleteMany({});
    await Notification.collection.dropIndexes();
});

describe("notification dedup index on a fresh database", () => {
    it("lets a member hold several notifications without a key and refuses a repeated key", async () => {
        await Notification.createIndexes();
        await expectKeyRules();
    });
});

describe("notification dedup index on a database where the older index never built", () => {
    it("keeps every stored notification, leaves a repeated key on the first one only, and applies the new rules", async () => {
        const [first, repeat, , , single] = await Notification.create([
            makeNotification({ deduplicationKey: "repeated" }),
            makeNotification({ deduplicationKey: "repeated" }),
            makeNotification({ deduplicationKey: null }),
            makeNotification({ deduplicationKey: null }),
            makeNotification({ deduplicationKey: "single" }),
        ], { ordered: true });
        await runMigrations();
        expect(await Notification.countDocuments({ tenantId })).toBe(5);
        expect((await Notification.findById(first!._id))?.deduplicationKey).toBe("repeated");
        expect((await Notification.findById(repeat!._id))?.deduplicationKey).toBeUndefined();
        expect((await Notification.findById(single!._id))?.deduplicationKey).toBe("single");
        await expectKeyRules();
    });
});

describe("notification dedup index on a database with the older index", () => {
    beforeEach(async () => {
        await Notification.collection.createIndex(DEDUP_KEYS, { unique: true, sparse: true });
        await Notification.create(makeNotification());
        await Notification.create(makeNotification({ deduplicationKey: "existing" }));
        await expect(Notification.create(makeNotification())).rejects.toMatchObject({ code: 11000 });
    });

    it("replaces the index, keeps the stored notifications, and applies the new rules", async () => {
        await runMigrations();
        const indexes = await dedupIndexes();
        expect(indexes).toHaveLength(1);
        expect(indexes[0]).toMatchObject({
            name: INDEX_NAME,
            unique: true,
            partialFilterExpression: { deduplicationKey: { $type: "string" } },
        });
        expect(await Notification.countDocuments({ tenantId })).toBe(2);
        await expectKeyRules();
        // The declared index now matches the stored one
        await expect(Notification.createIndexes()).resolves.not.toThrow();
    });

    it("refuses a repeated key at every step of the switch", async () => {
        const collection = Notification.collection;
        const createIndex = collection.createIndex.bind(collection);
        const outcomes: unknown[] = [];
        // Tried right before each index build: the old index may already be gone
        vi.spyOn(collection, "createIndex").mockImplementation(async (...args) => {
            const duplicate = Notification.create(makeNotification({ deduplicationKey: "existing" }));
            outcomes.push(await duplicate.then(() => "stored", (error: { code?: unknown }) => error.code));
            return createIndex(...args);
        });
        await runMigrations();
        expect(outcomes.length).toBeGreaterThan(0);
        expect(outcomes.every((outcome) => outcome === 11000)).toBe(true);
    });

    it("runs once, and a second start changes nothing", async () => {
        await runMigrations();
        const createIndex = vi.spyOn(Notification.collection, "createIndex");
        const dropIndex = vi.spyOn(Notification.collection, "dropIndex");
        await runMigrations();
        expect(createIndex).not.toHaveBeenCalled();
        expect(dropIndex).not.toHaveBeenCalled();
        const run = await MigrationRun.findOne({ tenantId, migrationId: DEDUP_MIGRATION_ID });
        expect(run?.status).toBe("completed");
    });

    it("finishes on the next start when it failed halfway", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const collection = Notification.collection;
        const dropIndex = collection.dropIndex.bind(collection);
        vi.spyOn(collection, "dropIndex").mockImplementationOnce(async (...args) => {
            await dropIndex(...args);
            throw new Error("connection lost");
        });
        await expect(runMigrations()).rejects.toThrow("connection lost");
        await runMigrations();
        expect(await dedupIndexes()).toHaveLength(1);
        await expectKeyRules();
    });
});
