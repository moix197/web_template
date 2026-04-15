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

import Interest from "../../../../../apps/base-app/src/data/models/Interest.model";
import Invite from "../../../../../apps/base-app/src/data/models/Invites.model";

let db: TestDbHandle;

beforeAll(async () => {
    db = await setupTestDb();
    await Interest.syncIndexes();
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

describe("Interest compound index is tenantId-first on the collection", () => {
    let indexNames: string[];

    beforeAll(async () => {
        const indexes = (await Interest.collection.indexes()) as MongoIndex[];
        indexNames = indexes.map((i) => i.name ?? "");
    });

    it("shows tenantId_1_status_1", () => {
        expect(indexNames).toContain("tenantId_1_status_1");
    });

    it("does NOT show the legacy status_1_tenantId_1", () => {
        expect(indexNames).not.toContain("status_1_tenantId_1");
    });
});
