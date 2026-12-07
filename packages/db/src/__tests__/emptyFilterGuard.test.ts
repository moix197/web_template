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
import { isUnconstrainedFilter } from "../../utils/filterGuard";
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
    // Mongoose 8 casts these to {} (whole collection)
    ["empty $or", { $or: [] }],
    ["empty $and", { $and: [] }],
    ["empty $nor", { $nor: [] }],
    ["all-undefined", { _id: undefined, tenantId: undefined }],
    ["$comment-only", { $comment: "audit" }],
];

describe("isUnconstrainedFilter", () => {
    it.each<[string, unknown, boolean]>([
        ["empty object", {}, true],
        ["missing", undefined, true],
        ["empty $or", { $or: [] }, true],
        ["empty $and", { $and: [] }, true],
        ["empty $nor", { $nor: [] }, true],
        ["$or with only empty branches", { $or: [{}, {}] }, true],
        ["$or with one match-all branch", { $or: [{}, { status: "active" }] }, true],
        ["$and with only empty branches", { $and: [{}, { $or: [] }] }, true],
        ["$nor with only empty branches", { $nor: [{}] }, true],
        ["nested empty logical", { $and: [{ $or: [{ $and: [] }] }] }, true],
        ["non-array logical", { $or: { a: 1 } }, true],
        ["every key undefined", { _id: undefined, tenantId: undefined }, true],
        ["empty logical plus undefined", { $or: [], _id: undefined }, true],
        ["tenantId alone", { tenantId: TENANT }, false],
        ["_id", { _id: ITEM }, false],
        ["operator object", { status: { $in: ["active", "pending"] } }, false],
        ["null value (matches missing field)", { deletedAt: null }, false],
        ["non-empty $or", { $or: [{ _id: ITEM }, { ownerId: ITEM }] }, false],
        ["$and with one constrained branch", { $and: [{}, { _id: ITEM }] }, false],
        ["empty $or next to a real key", { $or: [], tenantId: TENANT }, false],
        ["undefined key next to a real key", { _id: undefined, tenantId: TENANT }, false],
        ["$comment alone", { $comment: "audit" }, true],
        ["$comment next to an empty $or", { $comment: "audit", $or: [] }, true],
        ["$comment next to a real key", { $comment: "audit", tenantId: TENANT }, false],
        ["$expr: true", { $expr: true }, true],
        ["$expr: 1", { $expr: 1 }, true],
        ["$expr: true inside $or", { $or: [{ $expr: true }, { _id: ITEM }] }, true],
        ["$expr: true next to a real key", { $expr: true, tenantId: TENANT }, false],
        ["$expr: false", { $expr: false }, false],
        ["$expr: non-empty string literal", { $expr: "yes" }, true],
        ["$expr: empty string literal", { $expr: "" }, true],
        ["$expr: $$ROOT variable", { $expr: "$$ROOT" }, true],
        ["$expr: array literal", { $expr: [0] }, true],
        ["$expr: 0", { $expr: 0 }, false],
        ["$expr: field path", { $expr: "$active" }, false],
        ["$expr: empty object", { $expr: {} }, true],
        ["$expr: $literal true", { $expr: { $literal: true } }, true],
        ["$expr: $literal string", { $expr: { $literal: "$active" } }, true],
        ["$expr: $literal 0", { $expr: { $literal: 0 } }, false],
        ["$expr: $literal false", { $expr: { $literal: false } }, false],
        ["$expr expression", { $expr: { $gt: ["$attempts", 3] } }, false],
        ["$where alone", { $where: "true" }, true],
        ["$where next to a real key", { $where: "true", tenantId: TENANT }, true],
        ["$where inside $and", { tenantId: TENANT, $and: [{ $where: "true" }] }, true],
    ])("%s -> %s", (_label, filter, expected) => {
        expect(isUnconstrainedFilter(filter)).toBe(expected);
    });
});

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

    it.each([{ $or: [] }, { $and: [] }, { $nor: [] }])(
        "updateManyInDb refuses the match-all filter %o",
        async (filter) => {
            const tasks = makeModel();
            await expect(
                updateManyInDb({ category: "tasks", filter, update: { a: 1 }, models: { tasks } }),
            ).rejects.toThrow(/non-empty filter/);
            expect(tasks.updateMany).not.toHaveBeenCalled();
        },
    );

    it.each([
        ["top level", { $where: "true" }],
        ["next to a real key", { tenantId: TENANT, $where: "true" }],
        ["inside $or", { tenantId: TENANT, $or: [{ $where: "true" }] }],
    ])("updateManyInDb refuses $where (%s)", async (_label, filter) => {
        const tasks = makeModel();
        await expect(
            updateManyInDb({ category: "tasks", filter, update: { a: 1 }, models: { tasks } }),
        ).rejects.toThrow("does not accept $where filters");
        expect(tasks.updateMany).not.toHaveBeenCalled();
    });

    it("updateManyInDb still writes with a non-empty $or", async () => {
        const tasks = makeModel();
        const filter = { tenantId: TENANT, $or: [{ _id: ITEM }, { ownerId: ITEM }] };
        await updateManyInDb({ category: "tasks", filter, update: { a: 1 }, models: { tasks } });
        expect(tasks.updateMany).toHaveBeenCalledWith(filter, expect.anything(), expect.anything());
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

describe("always-true $expr filter", () => {
    it("updateManyInDb refuses { $expr: true }", async () => {
        const tasks = makeModel();
        await expect(
            updateManyInDb({ category: "tasks", filter: { $expr: true }, update: { a: 1 }, models: { tasks } }),
        ).rejects.toThrow(/non-empty filter/);
        expect(tasks.updateMany).not.toHaveBeenCalled();
    });
});
