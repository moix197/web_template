import { describe, it, expect, vi, beforeEach } from "vitest";

const fileSystemModel = { findOne: vi.fn() };
const insertDocument = vi.fn().mockResolvedValue({ _id: "file" });
const upload = vi.fn().mockResolvedValue({ error: null });

vi.mock("../../config", () => ({
    getFileExplorerConfig: () => ({ fileSystemModel, insertDocument, enviroment: "supabase", bucketName: "files" }),
    getStorageClient: () => ({
        storage: {
            from: () => ({
                upload,
                getPublicUrl: () => ({ data: { publicUrl: "https://s.example/f" } }),
            }),
        },
    }),
    isPrivateBucketMode: () => false,
}));
vi.mock("../utils/helpers", () => ({
    getOrCreateParentFolder: vi.fn(),
    getParentObjFromDb: vi.fn(),
    getRelatedPaths: vi.fn(),
}));

import { uploadFile } from "../server/uploadFile";
import { getOrCreateParentFolder, getParentObjFromDb, getRelatedPaths } from "../utils/helpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const FOLDER = "64b7f0c2a1b2c3d4e5f6071a";
const ROOT = { _id: "root", name: ITEM, path: `${TENANT}/books/${ITEM}`, isDirectory: true as const };

function makeFile(overrides: Record<string, unknown> = {}) {
    return {
        name: "doc.pdf",
        type: "application/pdf",
        size: 10,
        arrayBuffer: async () => new ArrayBuffer(10),
        ...overrides,
    };
}

function makeArgs(overrides: Record<string, unknown> = {}): Parameters<typeof uploadFile>[0] {
    return Object.assign(
        { file: makeFile(), imageCategory: "books", parentFolderId: ITEM, tenantId: TENANT },
        overrides,
    );
}

describe("uploadFile input validation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getOrCreateParentFolder).mockResolvedValue(ROOT);
        vi.mocked(getRelatedPaths).mockResolvedValue({
            itemPath: `${ROOT.path}/doc.pdf`,
            fullItemPath: "",
            parentFolderPath: ROOT.path,
            fullParentFolderPath: "",
        });
    });

    it("uploads into the item folder with an allowlisted type", async () => {
        await uploadFile(makeArgs());
        expect(upload).toHaveBeenCalledWith(expect.any(String), expect.anything(), expect.objectContaining({ contentType: "application/pdf" }));
        expect(insertDocument).toHaveBeenCalledWith(fileSystemModel, expect.objectContaining({ tenantId: TENANT, mimeType: "application/pdf" }), expect.any(String));
    });

    it("stores non-allowlisted types as application/octet-stream", async () => {
        await uploadFile(makeArgs({ file: makeFile({ type: "text/html" }) }));
        expect(upload).toHaveBeenCalledWith(expect.any(String), expect.anything(), expect.objectContaining({ contentType: "application/octet-stream" }));
        expect(insertDocument).toHaveBeenCalledWith(fileSystemModel, expect.objectContaining({ mimeType: "application/octet-stream" }), expect.any(String));
    });

    it.each([
        ["dotted subFolder", { subFolder: "a.b" }],
        ["slash subFolder", { subFolder: "../x" }],
        ["$ subFolder", { subFolder: "$set" }],
        ["traversal imageCategory", { imageCategory: "../other" }],
        ["non-ObjectId parentFolderId", { parentFolderId: "x/../y" }],
        ["missing tenant", { tenantId: undefined }],
        ["oversized file", { file: makeFile({ size: 26 * 1024 * 1024 }) }],
    ])("rejects %s before any DB or storage call", async (_label, overrides) => {
        await expect(uploadFile(makeArgs(overrides))).rejects.toThrow();
        expect(getOrCreateParentFolder).not.toHaveBeenCalled();
        expect(getParentObjFromDb).not.toHaveBeenCalled();
        expect(upload).not.toHaveBeenCalled();
        expect(insertDocument).not.toHaveBeenCalled();
    });

    it("looks up the client parentId within the caller's tenant", async () => {
        fileSystemModel.findOne.mockResolvedValue({ _id: FOLDER, isDirectory: true, path: `${ROOT.path}/sub` });
        await uploadFile(makeArgs({ parentId: FOLDER }));
        expect(fileSystemModel.findOne).toHaveBeenCalledWith({ _id: FOLDER, tenantId: TENANT, isDirectory: true });
        expect(insertDocument).toHaveBeenCalledWith(fileSystemModel, expect.objectContaining({ parentId: FOLDER }), expect.any(String));
    });

    it("rejects another tenant's parentId without uploading", async () => {
        fileSystemModel.findOne.mockResolvedValue(null);
        await expect(uploadFile(makeArgs({ parentId: FOLDER }))).rejects.toThrow();
        expect(upload).not.toHaveBeenCalled();
        expect(insertDocument).not.toHaveBeenCalled();
    });

    it("rejects a same-tenant parentId outside the authorized item folder", async () => {
        fileSystemModel.findOne.mockResolvedValue({ _id: FOLDER, isDirectory: true, path: `${TENANT}/books/other` });
        await expect(uploadFile(makeArgs({ parentId: FOLDER }))).rejects.toThrow();
        expect(upload).not.toHaveBeenCalled();
        expect(insertDocument).not.toHaveBeenCalled();
    });
});
