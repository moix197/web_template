import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../connection", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));

import { consumeRateLimit } from "../rateLimit";

const TENANT_ID = "64b000000000000000000001";
const WINDOW_MS = 15 * 60 * 1000;
const NOW = Date.parse("2026-03-25T04:07:30Z");
const WINDOW_START = new Date("2026-03-25T04:00:00Z");
const WINDOW_END = new Date("2026-03-25T04:15:00Z");

const duplicateKeyError = () => Object.assign(new Error("E11000 duplicate key"), { code: 11000 });

function makeBucketModel() {
    return { findOneAndUpdate: vi.fn() };
}

function consume(bucketModel: ReturnType<typeof makeBucketModel>, overrides = {}) {
    return consumeRateLimit({ tenantId: TENANT_ID, key: "k", limit: 3, windowMs: WINDOW_MS, bucketModel, now: NOW, ...overrides });
}

describe("consumeRateLimit", () => {
    let bucketModel: ReturnType<typeof makeBucketModel>;

    beforeEach(() => {
        bucketModel = makeBucketModel();
    });

    it("atomically increments the current fixed-window bucket with a TTL expiry", async () => {
        bucketModel.findOneAndUpdate.mockResolvedValue({ count: 1 });

        await expect(consume(bucketModel)).resolves.toEqual({ allowed: true, count: 1, remaining: 2, resetAt: WINDOW_END });

        const [filter, update, options] = bucketModel.findOneAndUpdate.mock.calls[0];
        expect(filter).toEqual(expect.objectContaining({ key: "k", windowStart: WINDOW_START }));
        expect(String(filter.tenantId)).toBe(TENANT_ID);
        expect(update).toEqual({ $inc: { count: 1 }, $setOnInsert: { expiresAt: WINDOW_END } });
        expect(options).toEqual(expect.objectContaining({ upsert: true, new: true }));
    });

    it("allows the hit that reaches the limit and blocks the next one", async () => {
        bucketModel.findOneAndUpdate.mockResolvedValueOnce({ count: 3 }).mockResolvedValueOnce({ count: 4 });

        await expect(consume(bucketModel)).resolves.toEqual(expect.objectContaining({ allowed: true, remaining: 0 }));
        await expect(consume(bucketModel)).resolves.toEqual(expect.objectContaining({ allowed: false, count: 4, remaining: 0 }));
    });

    it("starts a new bucket in the next window", async () => {
        bucketModel.findOneAndUpdate.mockResolvedValue({ count: 1 });
        await consume(bucketModel, { now: WINDOW_END.getTime() });
        expect(bucketModel.findOneAndUpdate.mock.calls[0][0].windowStart).toEqual(WINDOW_END);
    });

    it("retries once when a concurrent first hit wins the upsert race", async () => {
        bucketModel.findOneAndUpdate.mockRejectedValueOnce(duplicateKeyError()).mockResolvedValueOnce({ count: 2 });

        await expect(consume(bucketModel)).resolves.toEqual(expect.objectContaining({ allowed: true, count: 2 }));
        expect(bucketModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
    });

    it("rethrows a second duplicate-key error and other database errors", async () => {
        bucketModel.findOneAndUpdate.mockRejectedValue(duplicateKeyError());
        await expect(consume(bucketModel)).rejects.toThrow("E11000");
        expect(bucketModel.findOneAndUpdate).toHaveBeenCalledTimes(2);

        bucketModel.findOneAndUpdate.mockReset().mockRejectedValue(new Error("network"));
        await expect(consume(bucketModel)).rejects.toThrow("network");
        expect(bucketModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });

    it("rejects invalid parameters without touching the database", async () => {
        await expect(consume(bucketModel, { key: "" })).rejects.toThrow("key is required");
        await expect(consume(bucketModel, { limit: 0 })).rejects.toThrow("must be positive");
        await expect(consume(bucketModel, { windowMs: NaN })).rejects.toThrow("must be positive");
        expect(bucketModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
});
