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
import { makeFakeModel, makeUpdateResult } from "./fakes";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";

function makeModel() {
    const updateOne = vi.fn<DbModel["updateOne"]>(async () => makeUpdateResult({ matchedCount: 1, modifiedCount: 1 }));
    return Object.assign(makeFakeModel({ updateOne }), { updateOne });
}

describe("addItemsWithTransaction update operations", () => {
    beforeEach(() => vi.clearAllMocks());

    it("writes $set of the flattened update by default", async () => {
        const subs = makeModel();
        await addItemsWithTransaction({
            operations: [{ type: "update", category: "subs", filter: { _id: ITEM, tenantId: TENANT }, update: { meta: { a: { b: 1 } } } }],
            models: { subs },
        });
        expect(subs.updateOne).toHaveBeenCalledWith(
            { _id: ITEM, tenantId: TENANT },
            { $set: { "meta.a.b": 1 } },
            expect.objectContaining({ session }),
        );
    });

    it("writes rawUpdate operators as given (whole-object $set, $unset)", async () => {
        const subs = makeModel();
        const rawUpdate = { $set: { "meta.a": { b: 1 } }, $unset: { "meta.c": "" } };
        await addItemsWithTransaction({
            operations: [{ type: "update", category: "subs", filter: { _id: ITEM, tenantId: TENANT }, update: { ignored: true }, rawUpdate }],
            models: { subs },
        });
        expect(subs.updateOne).toHaveBeenCalledWith({ _id: ITEM, tenantId: TENANT }, rawUpdate, expect.objectContaining({ session }));
    });
});
