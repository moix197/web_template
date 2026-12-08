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
import { getOrCreateParentFolder, getRelatedPaths } from "../utils/helpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const PARENT = "64b7f0c2a1b2c3d4e5f60719";

/** Merges deliberately invalid input over a valid argument object, keeping the call site's type. */
function untrusted<T extends object>(valid: T, invalid: Record<string, unknown>): T {
    return Object.assign({}, valid, invalid);
}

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
        ["traversal parentCategory", { name: "new", parentCategory: "../other", tenantId: TENANT }],
        ["dotted parentCategory", { name: "new", parentCategory: "a.b", tenantId: TENANT }],
        ["$ parentCategory", { name: "new", parentCategory: "$where", tenantId: TENANT }],
        ["non-ObjectId parentFolderId", { name: "new", parentCategory: "books", parentFolderId: "../x", tenantId: TENANT }],
    ])("rejects %s", async (_label, args) => {
        await expect(createFolder(untrusted({ name: "new", tenantId: TENANT }, args))).rejects.toThrow();
        expect(getOrCreateParentFolder).not.toHaveBeenCalled();
        expect(insertDocument).not.toHaveBeenCalled();
    });

    it("rejects a same-tenant parentId outside the authorized item folder", async () => {
        fileSystemModel.findOne.mockResolvedValue({ _id: PARENT, tenantId: TENANT, isDirectory: true, path: "other/folder" });
        await expect(
            createFolder({ name: "new", parentId: PARENT, parentCategory: "books", tenantId: TENANT }),
        ).rejects.toThrow();
        expect(insertDocument).not.toHaveBeenCalled();
    });
});

describe("createFolder item-folder level names", () => {
    const OTHER_ITEM = "64b7f0c2a1b2c3d4e5f6071b";
    beforeEach(() => vi.clearAllMocks());

    it("refuses an ObjectId-shaped name directly under a category root (category-only create)", async () => {
        vi.mocked(getRelatedPaths).mockResolvedValueOnce({ itemPath: `${TENANT}/books/${OTHER_ITEM}`, fullItemPath: "/x", parentFolderPath: "", fullParentFolderPath: "" });

        await expect(
            createFolder({ name: OTHER_ITEM, parentCategory: "books", tenantId: TENANT }),
        ).rejects.toThrow("Invalid folder name");
        expect(insertDocument).not.toHaveBeenCalled();
    });

    it("allows a normal name directly under a category root", async () => {
        vi.mocked(getRelatedPaths).mockResolvedValueOnce({ itemPath: `${TENANT}/books/notes`, fullItemPath: "/x", parentFolderPath: "", fullParentFolderPath: "" });

        await createFolder({ name: "notes", parentCategory: "books", tenantId: TENANT });

        expect(insertDocument).toHaveBeenCalled();
    });

    it("allows an ObjectId-shaped name inside an item folder", async () => {
        vi.mocked(getRelatedPaths).mockResolvedValueOnce({ itemPath: `${TENANT}/books/${PARENT}/${OTHER_ITEM}`, fullItemPath: "/x", parentFolderPath: "", fullParentFolderPath: "" });

        await createFolder({ name: OTHER_ITEM, parentCategory: "books", parentFolderId: PARENT, tenantId: TENANT });

        expect(insertDocument).toHaveBeenCalled();
    });
});

describe("createFolder insert result", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        fileSystemModel.findOne.mockResolvedValue({ _id: PARENT, tenantId: TENANT, isDirectory: true, path: "books" });
    });

    it("propagates a failed insert instead of reporting success", async () => {
        insertDocument.mockRejectedValueOnce(new Error("db down"));
        await expect(
            createFolder({ name: "new", parentId: PARENT, tenantId: TENANT }),
        ).rejects.toThrow("db down");
    });

    it("throws when the insert returns nothing", async () => {
        insertDocument.mockResolvedValueOnce(null);
        await expect(
            createFolder({ name: "new", parentId: PARENT, tenantId: TENANT }),
        ).rejects.toThrow("We couldn't create the folder");
    });
});
