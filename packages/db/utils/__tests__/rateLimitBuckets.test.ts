import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../connection", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));

import { createMongoRateLimitStore } from "../rateLimitBuckets";

const TENANT_ID = "64b000000000000000000001";
const NOW = 1_700_000_000_000;
const KEY = "rl:v1:fixed-window:ai-llm-daily:tenant_1:1699920000000";

function makeBucketModel() {
    return { findOneAndUpdate: vi.fn(), findOne: vi.fn() };
}

function makeBucket(overrides: Partial<{ count: number; expiresAt: Date }> = {}) {
    return { tenantId: TENANT_ID, key: KEY, count: 1, expiresAt: new Date(NOW + 1000), ...overrides };
}

const duplicateKeyError = () => Object.assign(new Error("E11000 duplicate key"), { code: 11000 });

describe("createMongoRateLimitStore.increment", () => {
    let bucketModel: ReturnType<typeof makeBucketModel>;

    beforeEach(() => {
        bucketModel = makeBucketModel();
    });

    const makeStore = () => createMongoRateLimitStore({ bucketModel, tenantId: TENANT_ID, now: () => NOW });

    it("atomically upserts and increments the bucket scoped to the tenant", async () => {
        bucketModel.findOneAndUpdate.mockResolvedValue(makeBucket({ count: 3 }));

        await expect(makeStore().increment(KEY, 1000)).resolves.toEqual({ count: 3, expiresAt: NOW + 1000 });

        const [filter, update, options] = bucketModel.findOneAndUpdate.mock.calls[0]!;
        expect(String(filter.tenantId)).toBe(TENANT_ID);
        expect(filter.key).toBe(KEY);
        expect(update).toEqual({ $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(NOW + 1000) } });
        expect(options).toEqual(expect.objectContaining({ upsert: true, returnDocument: "after" }));
    });

    it("passes a custom amount to $inc", async () => {
        bucketModel.findOneAndUpdate.mockResolvedValue(makeBucket({ count: 5 }));
        await makeStore().increment(KEY, 1000, 5);
        expect(bucketModel.findOneAndUpdate.mock.calls[0]![1]).toEqual(expect.objectContaining({ $inc: { count: 5 } }));
    });

    it("retries once when a concurrent upsert wins the insert race", async () => {
        bucketModel.findOneAndUpdate
            .mockRejectedValueOnce(duplicateKeyError())
            .mockResolvedValueOnce(makeBucket({ count: 2 }));

        await expect(makeStore().increment(KEY, 1000)).resolves.toEqual(expect.objectContaining({ count: 2 }));
        expect(bucketModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
    });

    it("throws when the retry also collides (no infinite loop)", async () => {
        bucketModel.findOneAndUpdate.mockRejectedValue(duplicateKeyError());
        await expect(makeStore().increment(KEY, 1000)).rejects.toThrow("E11000");
        expect(bucketModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
    });

    it("rethrows other database errors without retrying", async () => {
        bucketModel.findOneAndUpdate.mockRejectedValue(new Error("network"));
        await expect(makeStore().increment(KEY, 1000)).rejects.toThrow("network");
        expect(bucketModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });

    it("throws on an unexpected document instead of reporting a count", async () => {
        bucketModel.findOneAndUpdate.mockResolvedValue(null);
        await expect(makeStore().increment(KEY, 1000)).rejects.toThrow("unexpected document shape");
    });
});

describe("createMongoRateLimitStore creation", () => {
    // Regression: an invalid tenant id only failed later, on every increment.
    it("throws at creation for a non-ObjectId tenantId, without touching the model", () => {
        const bucketModel = makeBucketModel();
        expect(() => createMongoRateLimitStore({ bucketModel, tenantId: "not-an-id" })).toThrow(/SYSTEM_TENANT_ID/);
        expect(bucketModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
});

describe("createMongoRateLimitStore.get", () => {
    it("reads only unexpired buckets for the tenant", async () => {
        const bucketModel = makeBucketModel();
        bucketModel.findOne.mockResolvedValue(makeBucket({ count: 4 }));
        const store = createMongoRateLimitStore({ bucketModel, tenantId: TENANT_ID, now: () => NOW });

        await expect(store.get(KEY)).resolves.toEqual({ count: 4, expiresAt: NOW + 1000 });
        const [filter] = bucketModel.findOne.mock.calls[0]!;
        expect(String(filter.tenantId)).toBe(TENANT_ID);
        expect(filter.expiresAt).toEqual({ $gt: new Date(NOW) });
    });

    it("returns null when no bucket exists", async () => {
        const bucketModel = makeBucketModel();
        bucketModel.findOne.mockResolvedValue(null);
        const store = createMongoRateLimitStore({ bucketModel, tenantId: TENANT_ID, now: () => NOW });
        await expect(store.get(KEY)).resolves.toBeNull();
    });
});
