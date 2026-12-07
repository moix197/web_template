import { describe, it, expect, vi, beforeEach } from "vitest";

const session = {
    startTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    abortTransaction: vi.fn(),
    endSession: vi.fn(),
};

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({
        client: { startSession: () => session },
        db: {},
    })),
}));

import { addItemsWithTransaction } from "../../server/crud";
import type { DbModel } from "../../utils/types";
import { makeDeleteResult, makeFakeModel, makeSessionQuery } from "./fakes";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";

function makeModel() {
    const withSession = (deletedCount: number) => makeSessionQuery(makeDeleteResult({ deletedCount }));
    const deleteOne = vi.fn<DbModel["deleteOne"]>(() => withSession(1));
    const deleteMany = vi.fn<DbModel["deleteMany"]>(() => withSession(3));
    return Object.assign(makeFakeModel({ deleteOne, deleteMany }), { deleteOne, deleteMany });
}

describe("addItemsWithTransaction delete operations", () => {
    beforeEach(() => vi.clearAllMocks());

    it("uses deleteOne with the tenant-scoped filter when single is set", async () => {
        const tasks = makeModel();
        await addItemsWithTransaction({
            operations: [
                { type: "delete", category: "tasks", filter: { _id: ITEM, tenantId: TENANT }, single: true },
            ],
            models: { tasks },
        });
        expect(tasks.deleteOne).toHaveBeenCalledWith({ _id: ITEM, tenantId: TENANT });
        expect(tasks.deleteMany).not.toHaveBeenCalled();
    });

    it("keeps deleteMany for hook cascades", async () => {
        const memberships = makeModel();
        await addItemsWithTransaction({
            operations: [{ type: "delete", category: "memberships", filter: { scopeId: ITEM } }],
            models: { memberships },
        });
        expect(memberships.deleteMany).toHaveBeenCalledWith({ scopeId: ITEM });
        expect(memberships.deleteOne).not.toHaveBeenCalled();
    });
});
