import { describe, it, expect, vi, beforeEach } from "vitest";
import { ObjectId } from "mongodb";

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({})),
}));

import { updateItemFromDb } from "../../server/crud";
import { bulkUpdateDocuments } from "../../utils/crud";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";

function makeModel() {
    return {
        updateOne: vi.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }),
        updateMany: vi.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }),
    };
}

describe("updateItemFromDb", () => {
    beforeEach(() => vi.clearAllMocks());

    it("keeps tenant constraints from filterValues and an authoritative _id", async () => {
        const tasks = makeModel();
        await updateItemFromDb({
            id: ITEM,
            category: "tasks",
            data: { status: "active" },
            models: { tasks },
            filterValues: { tenantId: TENANT, _id: "aaaaaaaaaaaaaaaaaaaaaaaa" },
        });
        const [filter] = tasks.updateOne.mock.calls[0];
        expect(filter.tenantId).toBe(TENANT);
        expect(filter._id).toEqual(new ObjectId(ITEM));
    });

    it.each([
        ["operator object", { $ne: null }],
        ["12-byte string", "aaaaaaaaaaaa"],
        ["empty", ""],
    ])("rejects a %s id without writing", async (_label, id) => {
        const tasks = makeModel();
        await expect(
            updateItemFromDb({ id: id as any, category: "tasks", data: {}, models: { tasks } }),
        ).rejects.toThrow();
        expect(tasks.updateOne).not.toHaveBeenCalled();
    });
});

describe("bulkUpdateDocuments", () => {
    beforeEach(() => vi.clearAllMocks());

    it("filters by tenantId", async () => {
        const model = makeModel();
        await bulkUpdateDocuments(model, [ITEM], { status: "active" }, TENANT);
        expect(model.updateMany).toHaveBeenCalledWith(
            { _id: { $in: [ITEM] }, tenantId: TENANT },
            expect.anything(),
            expect.anything(),
        );
    });

    it("rejects non-ObjectId ids", async () => {
        const model = makeModel();
        await expect(
            bulkUpdateDocuments(model, [{ $gt: "" }] as any, {}, TENANT),
        ).rejects.toThrow();
        expect(model.updateMany).not.toHaveBeenCalled();
    });

    it("rejects a missing tenant", async () => {
        const model = makeModel();
        await expect(bulkUpdateDocuments(model, [ITEM], {}, undefined as any)).rejects.toThrow();
        expect(model.updateMany).not.toHaveBeenCalled();
    });
});
