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
        const [filter, update, options] = tokens.findOneAndUpdate.mock.calls[0];
        expect(filter).toEqual({ _id: new ObjectId(ITEM), attempts: { $lt: 5 } });
        expect(update).toEqual({ $inc: { attempts: 1 } });
        expect(options).toEqual(expect.objectContaining({ new: true }));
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
        expect(tokens.findOneAndUpdate.mock.calls[0][1]).toEqual({ $inc: { attempts: 2 } });
    });
});
