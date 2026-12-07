/**
 * Real-Mongo check of the durable rate-limit store: atomic upsert + $inc under
 * concurrency, and the RateLimitBucket indexes (unique tenantId+key, TTL).
 */
import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/db";

// setupTestDb already connected mongoose; skip the env-based connection.
vi.mock("../../../utils/connection", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));

import RateLimitBucket from "../../../../../apps/base-app/src/data/models/RateLimitBucket.model";
import { createMongoRateLimitStore } from "../../../utils/rateLimitBuckets";

const TENANT_ID = "64b000000000000000000001";

let db: TestDbHandle;

beforeAll(async () => {
    db = await setupTestDb();
    await RateLimitBucket.syncIndexes();
});

afterAll(async () => {
    await teardownTestDb(db);
});

type MongoIndex = { name?: string; key: Record<string, number>; unique?: boolean; expireAfterSeconds?: number };

describe("createMongoRateLimitStore against MongoDB", () => {
    it("counts every concurrent increment exactly once", async () => {
        const store = createMongoRateLimitStore({ bucketModel: RateLimitBucket, tenantId: TENANT_ID });
        const results = await Promise.all(Array.from({ length: 20 }, () => store.increment("k:concurrent", 60_000)));

        expect(results.map((r) => r.count).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
        expect(await RateLimitBucket.countDocuments({ key: "k:concurrent" })).toBe(1);
        await expect(store.get("k:concurrent")).resolves.toEqual(expect.objectContaining({ count: 20 }));
    });

    it("keeps the first expiresAt for the life of the bucket", async () => {
        let now = 1_000_000;
        const store = createMongoRateLimitStore({ bucketModel: RateLimitBucket, tenantId: TENANT_ID, now: () => now });
        const first = await store.increment("k:expiry", 60_000);
        now += 5_000;
        const second = await store.increment("k:expiry", 60_000);
        expect(second.expiresAt).toBe(first.expiresAt);
    });

    it("materializes the unique tenantId+key and TTL indexes", async () => {
        const indexes = (await RateLimitBucket.collection.indexes()) as MongoIndex[];
        const unique = indexes.find((i) => i.name === "tenantId_1_key_1");
        const ttl = indexes.find((i) => i.name === "expiresAt_1");
        expect(unique?.unique).toBe(true);
        expect(Object.keys(unique?.key ?? {})[0]).toBe("tenantId");
        expect(ttl?.expireAfterSeconds).toBe(0);
    });
});
