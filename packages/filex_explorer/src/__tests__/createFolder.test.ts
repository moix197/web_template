import { describe, it, expect, vi, beforeEach } from "vitest";

const fileSystemModel = { findOne: vi.fn() };
const insertDocument = vi.fn().mockReturnValue({ _id: "new" });

vi.mock("../../config", () => ({
    getFileExplorerConfig: () => ({ fileSystemModel, insertDocument, enviroment: "supabase" }),
}));
vi.mock("../utils/helpers", () => ({
    getOrCreateParentFolder: vi.fn().mockResolvedValue({ _id: "root", name: "books", path: "books" }),
    getRelatedPaths: vi.fn().mockResolvedValue({ itemPath: "books/new", fullItemPath: "/x/books/new" }),
}));
vi.mock("../server/rename", () => ({
    isSafeItemName: (n: unknown) => typeof n === "string" && n.length > 0 && !/[\\/]/.test(n) && n !== "..",
}));

import { createFolder } from "../server/createFolder";
import { getRelatedPaths } from "../utils/helpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const PARENT = "64b7f0c2a1b2c3d4e5f60719";

describe("createFolder tenant checks", () => {
    beforeEach(() => vi.clearAllMocks());

    it("requires the client parentId to be a folder of the caller's tenant", async () => {
        fileSystemModel.findOne.mockResolvedValue({ _id: PARENT, tenantId: TENANT, isDirectory: true, path: "books" });
        await createFolder({ name: "new", parentId: PARENT, tenantId: TENANT });
        expect(fileSystemModel.findOne).toHaveBeenCalledWith({ _id: PARENT, tenantId: TENANT, isDirectory: true });
        expect(insertDocument).toHaveBeenCalledWith(fileSystemModel, expect.objectContaining({ tenantId: TENANT }));
    });

    it("rejects another tenant's parent folder without inserting", async () => {
        fileSystemModel.findOne.mockResolvedValue(null);
        await expect(createFolder({ name: "new", parentId: PARENT, tenantId: TENANT })).rejects.toThrow();
        expect(getRelatedPaths).not.toHaveBeenCalled();
        expect(insertDocument).not.toHaveBeenCalled();
    });

    it.each([
        ["missing tenant", { name: "new", tenantId: "" }],
        ["traversal name", { name: "../x", tenantId: TENANT }],
        ["operator parentId", { name: "new", parentId: { $ne: null }, tenantId: TENANT }],
    ])("rejects %s", async (_label, args) => {
        await expect(createFolder(args as any)).rejects.toThrow();
        expect(insertDocument).not.toHaveBeenCalled();
    });
});
