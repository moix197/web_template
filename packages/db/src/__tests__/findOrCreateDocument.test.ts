import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DbHydratedDocument } from "../../utils/types";
import { makeFakeModel, makeFindOneQuery } from "./fakes";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({ db: {}, client: {} })),
}));

import * as crud from "../../utils/crud";
import { findOrCreateDocument } from "../../utils/crud";

function unusedToObject<R>(): R {
    throw new Error("unused");
}

function makeStored(): DbHydratedDocument {
    return { _id: "64b7f0c2a1b2c3d4e5f60719", save: async () => null, toObject: unusedToObject };
}

function makeModel(existing: DbHydratedDocument | null, save: () => Promise<DbHydratedDocument | null>) {
    class Document implements DbHydratedDocument {
        save = save;
        toObject = unusedToObject;
    }
    return Object.assign(Document, makeFakeModel({ findOne: vi.fn(() => makeFindOneQuery(existing)) }));
}

describe("findOrCreateDocument", () => {
    beforeEach(() => vi.clearAllMocks());

    it("returns the existing document without saving", async () => {
        const stored = makeStored();
        const save = vi.fn(async () => null);

        await expect(
            findOrCreateDocument(makeModel(stored, save), { tenantId: TENANT }, { tenantId: TENANT }),
        ).resolves.toBe(stored);
        expect(save).not.toHaveBeenCalled();
    });

    it("saves and returns a new document when none matches", async () => {
        const stored = makeStored();

        await expect(
            findOrCreateDocument(makeModel(null, async () => stored), { tenantId: TENANT }, { tenantId: TENANT }),
        ).resolves.toBe(stored);
    });

    // Regression: the save error used to be returned as the result.
    it("throws when the insert fails", async () => {
        const saveError = new Error("E11000 duplicate key");
        const model = makeModel(null, async () => {
            throw saveError;
        });

        await expect(findOrCreateDocument(model, { tenantId: TENANT }, { tenantId: TENANT })).rejects.toBe(saveError);
    });
});

describe("deleteDocument", () => {
    // Regression: it closed the shared cached MongoClient. It had no callers and was removed.
    it("is no longer exported", () => {
        expect("deleteDocument" in crud).toBe(false);
    });
});
