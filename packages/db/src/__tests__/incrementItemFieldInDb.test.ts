import { describe, it, expect, vi } from "vitest";
import { ObjectId } from "mongodb";

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({})),
}));

import { incrementItemFieldInDb } from "../../server/crud";

const ITEM = "64b7f0c2a1b2c3d4e5f60719";

describe("incrementItemFieldInDb", () => {
    it("runs one findOneAndUpdate with $inc and the caller's conditional filter", async () => {
        const updated = { _id: ITEM, attempts: 3 };
        const tokens = { findOneAndUpdate: vi.fn().mockResolvedValue(updated) };

        const result = await incrementItemFieldInDb({
            category: "verificationTokens",
            filter: { _id: ITEM, attempts: { $lt: 5 } },
            field: "attempts",
            models: { verificationTokens: tokens },
        });

        expect(result).toBe(updated);
        expect(tokens.findOneAndUpdate).toHaveBeenCalledTimes(1);
        const [filter, update, options] = tokens.findOneAndUpdate.mock.calls[0]!;
        expect(filter).toEqual({ _id: new ObjectId(ITEM), attempts: { $lt: 5 } });
        expect(update).toEqual({ $inc: { attempts: 1 } });
        expect(options).toEqual(expect.objectContaining({ returnDocument: "after" }));
    });

    it("returns null when nothing matched (missing or at the cap)", async () => {
        const tokens = { findOneAndUpdate: vi.fn().mockResolvedValue(null) };
        await expect(
            incrementItemFieldInDb({
                category: "verificationTokens",
                filter: { _id: ITEM, attempts: { $lt: 5 } },
                field: "attempts",
                amount: 2,
                models: { verificationTokens: tokens },
            }),
        ).resolves.toBeNull();
        expect(tokens.findOneAndUpdate.mock.calls[0]![1]).toEqual({ $inc: { attempts: 2 } });
    });
});

describe("incrementItemFieldInDb input validation", () => {
    const makeModels = () => ({ verificationTokens: { findOneAndUpdate: vi.fn().mockResolvedValue(null) } });
    const call = (overrides: Record<string, unknown>, models = makeModels()) =>
        incrementItemFieldInDb({
            category: "verificationTokens",
            filter: { _id: ITEM },
            field: "attempts",
            models,
            ...overrides,
        });

    it.each(["$set", "a.$b", ".attempts", "attempts.", "a..b", "", "attempts count"])(
        "rejects field %j",
        async (field) => {
            const models = makeModels();
            await expect(call({ field }, models)).rejects.toThrow("plain field path");
            expect(models.verificationTokens.findOneAndUpdate).not.toHaveBeenCalled();
        },
    );

    it.each(["_id", "tenantId", "tenantId.x"])("refuses to increment %j", async (field) => {
        await expect(call({ field })).rejects.toThrow("refusing to increment");
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, 1.5, "1"])("rejects amount %j", async (amount) => {
        await expect(call({ amount })).rejects.toThrow("finite integer");
    });

    it("requires a non-empty filter", async () => {
        const models = makeModels();
        await expect(call({ filter: {} }, models)).rejects.toThrow("non-empty filter");
        expect(models.verificationTokens.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it.each([
        { $or: [] },
        { $and: [] },
        { _id: undefined },
        { $expr: true },
        { $expr: "yes" },
        { $expr: "$$ROOT" },
        { $expr: [] },
    ])("requires a constrained filter: %o", async (filter) => {
        const models = makeModels();
        await expect(call({ filter }, models)).rejects.toThrow("non-empty filter");
        expect(models.verificationTokens.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it.each([
        { $where: "true" },
        { _id: ITEM, $where: "true" },
        { _id: ITEM, $or: [{ $where: "true" }] },
    ])("refuses $where like the other write helpers: %o", async (filter) => {
        const models = makeModels();
        await expect(call({ filter }, models)).rejects.toThrow("incrementItemFieldInDb does not accept $where filters");
        expect(models.verificationTokens.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("accepts nested paths and negative integers", async () => {
        const models = makeModels();
        await call({ field: "stats.count", amount: -2 }, models);
        expect(models.verificationTokens.findOneAndUpdate.mock.calls[0]![1]).toEqual({ $inc: { "stats.count": -2 } });
    });

    // Regression: transformObjectIds rewrote the caller's filter in place.
    it("does not mutate the caller's filter", async () => {
        const filter = { _id: ITEM, $or: [{ attempts: { $lt: 5 } }], nested: { ref: ITEM } };
        const snapshot = JSON.parse(JSON.stringify(filter));
        const models = makeModels();
        await call({ filter }, models);
        expect(filter).toEqual(snapshot);
        expect(typeof filter._id).toBe("string");
        expect(models.verificationTokens.findOneAndUpdate.mock.calls[0]![0]._id).toEqual(new ObjectId(ITEM));
    });
});
