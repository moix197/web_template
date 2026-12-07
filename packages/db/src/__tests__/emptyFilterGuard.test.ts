/**
 * Update / delete helpers refuse a missing or empty filter (it would match the
 * whole collection, or an arbitrary first document).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const session = {
    startTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    abortTransaction: vi.fn(),
    endSession: vi.fn(),
};
const startSession = vi.fn(() => session);

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({ client: { startSession }, db: {} })),
}));

import { addItemsWithTransaction, findOneAndUpdateInDb, updateManyInDb } from "../../server/crud";
import { updateDocument } from "../../utils/crud";
import type { DbModel } from "../../utils/types";
import type { TransactionInputOperation } from "../../server/crud";
import { makeDeleteResult, makeFakeModel, makeSessionQuery, makeUpdateResult, untrusted } from "./fakes";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";

function makeModel() {
    const deleteOne = vi.fn<DbModel["deleteOne"]>(() => makeSessionQuery(makeDeleteResult()));
    const deleteMany = vi.fn<DbModel["deleteMany"]>(() => makeSessionQuery(makeDeleteResult({ deletedCount: 3 })));
    const updateOne = vi.fn<DbModel["updateOne"]>(async () => makeUpdateResult());
    const updateMany = vi.fn<DbModel["updateMany"]>(async () => makeUpdateResult());
    const findOneAndUpdate = vi.fn(async () => null);
    return Object.assign(
        makeFakeModel({ deleteOne, deleteMany, updateOne, updateMany, findOneAndUpdate }),
        { deleteOne, deleteMany, updateOne, updateMany, findOneAndUpdate },
    );
}

const BAD_FILTERS: Array<[string, unknown]> = [
    ["missing", undefined],
    ["null", null],
    ["empty", {}],
    ["an array", [{ tenantId: TENANT }]],
    ["a string", "{}"],
];

describe("addItemsWithTransaction filter guard", () => {
    beforeEach(() => vi.clearAllMocks());

    it.each(BAD_FILTERS)("rejects a delete with a %s filter before the transaction starts", async (_, filter) => {
        const tasks = makeModel();
        const operations = untrusted<TransactionInputOperation[]>([
            { type: "insert", category: "tasks", data: { tenantId: TENANT } },
            { type: "delete", category: "tasks", filter },
        ]);

        await expect(addItemsWithTransaction({ operations, models: { tasks } })).rejects.toThrow(
            /non-empty filter/,
        );
        expect(startSession).not.toHaveBeenCalled();
        expect(tasks.deleteMany).not.toHaveBeenCalled();
    });

    it.each(BAD_FILTERS)("rejects an update with a %s filter before the transaction starts", async (_, filter) => {
        const tasks = makeModel();
        const operations = untrusted<TransactionInputOperation[]>([
            { type: "update", category: "tasks", filter: { _id: ITEM, tenantId: TENANT }, update: { a: 1 } },
            { type: "update", category: "tasks", filter, update: { a: 1 } },
        ]);

        await expect(addItemsWithTransaction({ operations, models: { tasks } })).rejects.toThrow(
            /non-empty filter/,
        );
        expect(startSession).not.toHaveBeenCalled();
        expect(tasks.updateOne).not.toHaveBeenCalled();
    });

    it("runs operations with real filters", async () => {
        const tasks = makeModel();
        await addItemsWithTransaction({
            operations: [{ type: "delete", category: "tasks", filter: { tenantId: TENANT, projectId: ITEM } }],
            models: { tasks },
        });
        expect(tasks.deleteMany).toHaveBeenCalledWith({ tenantId: TENANT, projectId: ITEM });
    });
});

describe("single-call write helpers filter guard", () => {
    beforeEach(() => vi.clearAllMocks());

    it("updateDocument refuses an empty filter", async () => {
        const tasks = makeModel();
        await expect(updateDocument(tasks, {}, { a: 1 })).rejects.toThrow(/non-empty filter/);
        expect(tasks.updateOne).not.toHaveBeenCalled();
    });

    it("updateManyInDb refuses an empty filter", async () => {
        const tasks = makeModel();
        await expect(
            updateManyInDb({ category: "tasks", filter: {}, update: { a: 1 }, models: { tasks } }),
        ).rejects.toThrow(/non-empty filter/);
        expect(tasks.updateMany).not.toHaveBeenCalled();
    });

    it("findOneAndUpdateInDb refuses an empty filter", async () => {
        const tasks = makeModel();
        await expect(
            findOneAndUpdateInDb({ category: "tasks", filter: {}, update: { a: 1 }, models: { tasks } }),
        ).rejects.toThrow(/non-empty filter/);
        expect(tasks.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("updateDocument still writes with a filter", async () => {
        const tasks = makeModel();
        await updateDocument(tasks, { _id: ITEM, tenantId: TENANT }, { a: 1 });
        expect(tasks.updateOne).toHaveBeenCalledWith(
            { _id: ITEM, tenantId: TENANT },
            { $set: { a: 1 } },
            expect.objectContaining({ runValidators: true }),
        );
    });
});
