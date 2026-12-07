/**
 * Known issues surfaced while typing the low-level CRUD helpers. These pin
 * the CURRENT behavior so a fix is a deliberate, visible change.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeFakeModel, makeFindOneQuery } from "./fakes";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";

const { deleteOne, close } = vi.hoisted(() => ({
    deleteOne: vi.fn(async () => ({ acknowledged: true, deletedCount: 1 })),
    close: vi.fn(async () => undefined),
}));

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({
        db: { collection: () => ({ deleteOne }) },
        client: { close },
    })),
}));

import { deleteDocument, findOrCreateDocument } from "../../utils/crud";

describe("deleteDocument", () => {
    beforeEach(() => vi.clearAllMocks());

    // BUG: closes the shared (cached) MongoClient after one delete, which
    // breaks every later query on that connection. Flip to `it` once fixed.
    it.fails("leaves the shared client open", async () => {
        await deleteDocument("tasks", { tenantId: TENANT });
        expect(deleteOne).toHaveBeenCalledWith({ tenantId: TENANT });
        expect(close).not.toHaveBeenCalled();
    });
});

describe("findOrCreateDocument", () => {
    beforeEach(() => vi.clearAllMocks());

    // Known issue: a failed insert is returned as the result instead of being
    // thrown, so callers must check the value (e.g. for `_id`) themselves.
    it("returns the save error as its value when the insert fails", async () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        const saveError = new Error("E11000 duplicate key");
        class FailingDocument {
            save = async () => {
                throw saveError;
            };
            toObject = () => {
                throw new Error("unused");
            };
        }
        const findOne = vi.fn(() => makeFindOneQuery(null));
        const model = Object.assign(FailingDocument, makeFakeModel({ findOne }));

        const result = await findOrCreateDocument(model, { tenantId: TENANT }, { tenantId: TENANT });

        expect(result).toBe(saveError);
    });
});
