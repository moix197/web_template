import { describe, it, expect, vi, beforeEach } from "vitest";

const fileSystemModel = vi.hoisted(() => ({ find: vi.fn(), findById: vi.fn() }));

vi.mock("../../config", () => ({
    getFileExplorerConfig: () => ({ fileSystemModel, enviroment: "local" }),
    getStorageClient: vi.fn(),
}));

import { updateChildrenPathRecursive } from "../utils/helpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const DIR = "64b7f0c2a1b2c3d4e5f60719";
const SUBDIR = "64b7f0c2a1b2c3d4e5f6071a";

function makeNode(overrides: Record<string, unknown> = {}) {
    return {
        _id: DIR,
        tenantId: TENANT,
        name: "docs",
        path: "root/docs",
        isDirectory: true,
        save: vi.fn().mockResolvedValue(undefined),
        ...overrides,
    };
}

describe("updateChildrenPathRecursive", () => {
    beforeEach(() => vi.clearAllMocks());

    it("only rewrites children in the renamed item's tenant, recursively", async () => {
        const sub = makeNode({ _id: SUBDIR, name: "sub", path: "" });
        fileSystemModel.find.mockResolvedValueOnce([sub]).mockResolvedValueOnce([]);

        await updateChildrenPathRecursive(makeNode());

        expect(fileSystemModel.find).toHaveBeenNthCalledWith(1, { parentId: DIR, tenantId: TENANT });
        expect(fileSystemModel.find).toHaveBeenNthCalledWith(2, { parentId: SUBDIR, tenantId: TENANT });
        expect(sub.path).toBe("root/docs/sub");
        expect(sub.save).toHaveBeenCalled();
    });

    it("fails closed without a tenant on the item", async () => {
        await expect(updateChildrenPathRecursive(makeNode({ tenantId: undefined }))).rejects.toThrow(/tenant/);
        expect(fileSystemModel.find).not.toHaveBeenCalled();
    });
});
