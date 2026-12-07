import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// /api/upload size cap: the content-length pre-check is only an early exit. A
// chunked body has no content-length, so the authoritative check is uploadFile's
// `file.size` check, which must reject before any DB or storage write.

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const MAX_BYTES = 1000;

const m = vi.hoisted(() => ({
    upload: vi.fn(),
    insertDocument: vi.fn(),
    getOrCreateParentFolder: vi.fn(),
    attachDocumentReference: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }) => handlers.POST,
}));
vi.mock("@moix197/web_auth", () => ({
    requireUserWithRole: vi.fn(async () => ({
        userTenant: { _id: "64b7f0c2a1b2c3d4e5f607aa", role: "owner", tenantId: { _id: TENANT, industry: "weddings" } },
        userToken: { id: "u1" },
    })),
}));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({ checkUpdatePermission: vi.fn() }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/config/configs", () => ({ getConfigByCategory: () => ({}) }));
vi.mock("@/lib/fileSystemParentAccess", () => ({ assertParentItemUpdateAccess: vi.fn(async () => ({})) }));
vi.mock("@moix197/db/server", () => ({
    getDataFromDb: vi.fn(),
    updateItemFromDb: vi.fn(),
    deleteItemFromDb: vi.fn(),
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/server-helpers", () => ({ attachDocumentReference: m.attachDocumentReference }));

// Real uploadFile and size limit; only its storage client and folder helpers are faked.
const storageClient = { storage: { from: () => ({ upload: m.upload, getPublicUrl: () => ({ data: {} }) }) } };
vi.mock("../../../../packages/filex_explorer/config", () => ({
    getFileExplorerConfig: () => ({ insertDocument: m.insertDocument, fileSystemModel: {}, enviroment: "supabase" }),
    getStorageClient: () => storageClient,
    isPrivateBucketMode: () => false,
}));
vi.mock("../../../../packages/filex_explorer/src/utils/helpers", () => ({
    getOrCreateParentFolder: m.getOrCreateParentFolder,
    getParentObjFromDb: vi.fn(),
    getRelatedPaths: vi.fn(),
}));
vi.mock("@moix197/file_explorer", async () => ({
    uploadFile: (await import("../../../../packages/filex_explorer/src/server/uploadFile")).uploadFile,
    getMaxUploadBytes: (await import("../../../../packages/filex_explorer/src/utils/validation")).getMaxUploadBytes,
}));
vi.mock("@moix197/file_explorer/config", () => ({
    getStorageClient: () => storageClient,
    getFileExplorerConfig: () => ({}),
}));

import { POST } from "../app/api/upload/route";

// The customApiHandler mock above makes POST the raw route handler (it resolves to its plain result).
const run: (req: Request) => Promise<unknown> = POST;

function makeUploadRequest(fileBytes: number, headers: Record<string, string> = {}) {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(fileBytes)], "big.pdf", { type: "application/pdf" }));
    form.append("imageCategory", "books");
    form.append("parentFolderId", ITEM);
    form.append("tenantId", TENANT);
    return new Request("http://localhost/api/upload", { method: "POST", body: form, headers });
}

describe("/api/upload size cap", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("UPLOAD_MAX_BYTES", String(MAX_BYTES));
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("rejects an oversized file sent without content-length before any DB or storage write", async () => {
        const req = makeUploadRequest(MAX_BYTES + 1);
        expect(req.headers.get("content-length")).toBeNull();

        const res = await run(req);

        expect(res).toEqual({ err: true, message: "File is too large" });
        expect(m.getOrCreateParentFolder).not.toHaveBeenCalled();
        expect(m.upload).not.toHaveBeenCalled();
        expect(m.insertDocument).not.toHaveBeenCalled();
        expect(m.attachDocumentReference).not.toHaveBeenCalled();
    });

    it("rejects a declared oversized body before parsing the form", async () => {
        const req = makeUploadRequest(10, { "content-length": String(MAX_BYTES + 128 * 1024) });
        const formDataSpy = vi.spyOn(req, "formData");

        expect(await run(req)).toEqual({ err: true, message: "File is too large" });
        expect(formDataSpy).not.toHaveBeenCalled();
    });
});
