/**
 * Real-Mongo index materialization tests for the pre-launch index migration.
 *
 * Some declarations (TTL shorthand in particular) only prove themselves
 * once Mongoose hands the spec to a live MongoDB. We spin up an in-process
 * instance via `mongodb-memory-server`, call `syncIndexes()`, and then
 * inspect `collection.indexes()` to verify the shape that actually lands.
 */
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import {
    setupTestDb,
    teardownTestDb,
    type TestDbHandle,
} from "@moix197/test-utils/db";

import Invite from "../../../../../apps/base-app/src/data/models/Invites.model";

let db: TestDbHandle;

beforeAll(async () => {
    db = await setupTestDb();
    await Invite.syncIndexes();
});

afterAll(async () => {
    await teardownTestDb(db);
});

type MongoIndex = {
    name?: string;
    key: Record<string, number | string>;
    expireAfterSeconds?: number;
    unique?: boolean;
    sparse?: boolean;
};

describe("Invite.expiresAt TTL materializes on the collection", () => {
    it("collection.indexes() shows expiresAt_1 with expireAfterSeconds: 0", async () => {
        const indexes = (await Invite.collection.indexes()) as MongoIndex[];
        const ttl = indexes.find((i) => i.name === "expiresAt_1");
        expect(ttl).toBeDefined();
        expect(ttl?.expireAfterSeconds).toBe(0);
    });
});
