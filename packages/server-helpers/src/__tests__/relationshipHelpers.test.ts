import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@moix197/db/server", () => ({ getDataFromDb: vi.fn() }));

import { getDataFromDb } from "@moix197/db/server";
import { getRelatedItems, getRelatedItemsGrouped } from "../../relationshipHelpers";

const TENANT = "64b000000000000000000001";
const TASK = "64b0000000000000000000aa";
const PROJECT = "64b0000000000000000000bb";

beforeEach(() => {
    vi.mocked(getDataFromDb).mockReset();
    vi.mocked(getDataFromDb).mockImplementation(async ({ category }: { category: string }) =>
        category === "relationships"
            ? [{ tenantId: TENANT, from: { kind: "tasks", id: TASK }, to: { kind: "projects", id: PROJECT }, rel: "child_of" }]
            : [],
    );
});

// A relationship row can hold any id, so the item read itself must stay in the workspace.
describe.each([
    ["getRelatedItems", getRelatedItems],
    ["getRelatedItemsGrouped", getRelatedItemsGrouped],
])("%s", (_name, read) => {
    it("reads the related items inside the workspace only", async () => {
        await read({ tenantId: TENANT, entityKind: "tasks", entityId: TASK, models: {} });

        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "projects", data: { _id: { $in: [PROJECT] }, tenantId: TENANT } }),
        );
    });
});
