import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// /api/upload size cap: a missing Content-Length is refused (411), a declared
// oversized body is refused (413) before auth or parsing, the session is verified
// before the body is read, and the byte cap is enforced on the stream so a lying
// Content-Length cannot make the server buffer more than the cap.

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const MAX_BYTES = 1000;

const m = vi.hoisted(() => ({
    getVerifiedSessionUser: vi.fn(),
    requireUserWithRole: vi.fn(),
    upload: vi.fn(),
    insertDocument: vi.fn(),
    getOrCreateParentFolder: vi.fn(),
    attachDocumentReference: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }) => handlers.POST,
}));
vi.mock("@moix197/web_auth", () => ({
    getVerifiedSessionUser: m.getVerifiedSessionUser,
    requireUserWithRole: m.requireUserWithRole,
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

function makeForm(fileBytes: number) {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(fileBytes)], "big.pdf", { type: "application/pdf" }));
    form.append("imageCategory", "books");
    form.append("parentFolderId", ITEM);
    form.append("tenantId", TENANT);
    return form;
}

function makeUploadRequest(fileBytes: number, headers: Record<string, string> = {}) {
    return new Request("http://localhost/api/upload", { method: "POST", body: makeForm(fileBytes), headers });
}

// Serialized multipart body with an explicit (possibly lying) Content-Length.
async function makeDeclaredRequest(fileBytes: number, declaredLength?: number) {
    const encoded = new Request("http://localhost", { method: "POST", body: makeForm(fileBytes) });
    const bytes = new Uint8Array(await encoded.arrayBuffer());
    return new Request("http://localhost/api/upload", {
        method: "POST",
        body: bytes,
        headers: {
            "content-type": encoded.headers.get("content-type") ?? "",
            "content-length": String(declaredLength ?? bytes.byteLength),
        },
    });
}

async function statusAndBody(res: unknown) {
    expect(res).toBeInstanceOf(Response);
    const r = res as Response;
    return { status: r.status, body: await r.json() };
}

describe("/api/upload size cap", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("UPLOAD_MAX_BYTES", String(MAX_BYTES));
        m.getVerifiedSessionUser.mockResolvedValue({ id: "u1", role: "user" });
        m.requireUserWithRole.mockResolvedValue({
            userTenant: { _id: "64b7f0c2a1b2c3d4e5f607aa", role: "owner", tenantId: { _id: TENANT, industry: "workshop", status: "active" } },
            userToken: { id: "u1" },
        });
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("refuses a body without Content-Length (411) before auth or parsing", async () => {
        const req = makeUploadRequest(10);
        expect(req.headers.get("content-length")).toBeNull();
        const formDataSpy = vi.spyOn(req, "formData");

        const { status } = await statusAndBody(await run(req));

        expect(status).toBe(411);
        expect(m.getVerifiedSessionUser).not.toHaveBeenCalled();
        expect(formDataSpy).not.toHaveBeenCalled();
    });

    it("refuses a non-numeric Content-Length (411)", async () => {
        const req = makeUploadRequest(10, { "content-length": "abc" });
        expect((await statusAndBody(await run(req))).status).toBe(411);
    });

    it("rejects a declared oversized body (413) before auth or parsing", async () => {
        const req = makeUploadRequest(10, { "content-length": String(MAX_BYTES + 128 * 1024) });
        const formDataSpy = vi.spyOn(req, "formData");

        const { status, body } = await statusAndBody(await run(req));

        expect(status).toBe(413);
        expect(body).toEqual({ err: true, message: "File is too large" });
        expect(m.getVerifiedSessionUser).not.toHaveBeenCalled();
        expect(formDataSpy).not.toHaveBeenCalled();
    });

    it("verifies the session before reading the body: an anonymous caller's body is never read", async () => {
        m.getVerifiedSessionUser.mockRejectedValue(new Error("You need to be logged in to perform this action."));
        const req = await makeDeclaredRequest(10);

        await expect(run(req)).rejects.toThrow(/logged in/);

        expect(req.bodyUsed).toBe(false);
        expect(m.requireUserWithRole).not.toHaveBeenCalled();
    });

    it("enforces the cap on the stream when Content-Length lies (413, no DB or storage write)", async () => {
        const req = await makeDeclaredRequest(MAX_BYTES + 128 * 1024, 100);

        const { status, body } = await statusAndBody(await run(req));

        expect(status).toBe(413);
        expect(body).toEqual({ err: true, message: "File is too large" });
        expect(m.requireUserWithRole).not.toHaveBeenCalled();
        expect(m.upload).not.toHaveBeenCalled();
        expect(m.insertDocument).not.toHaveBeenCalled();
    });

    it("rejects an oversized file inside the multipart allowance before any DB or storage write", async () => {
        const req = await makeDeclaredRequest(MAX_BYTES + 1);

        const res = await run(req);

        expect(res).toEqual({ err: true, message: "File is too large" });
        expect(m.getOrCreateParentFolder).not.toHaveBeenCalled();
        expect(m.upload).not.toHaveBeenCalled();
        expect(m.insertDocument).not.toHaveBeenCalled();
        expect(m.attachDocumentReference).not.toHaveBeenCalled();
    });

    it("accepts a well-formed upload under the cap after session and membership checks", async () => {
        m.getOrCreateParentFolder.mockResolvedValue({ _id: "64b7f0c2a1b2c3d4e5f607bb", path: "books/x" });
        m.upload.mockResolvedValue({ data: { path: "books/x/big.pdf" }, error: null });
        m.insertDocument.mockResolvedValue({ _id: "64b7f0c2a1b2c3d4e5f607cc", name: "big.pdf" });
        const req = await makeDeclaredRequest(10);

        await run(req);

        expect(m.getVerifiedSessionUser).toHaveBeenCalledTimes(1);
        expect(m.requireUserWithRole).toHaveBeenCalledWith(
            expect.objectContaining({ data: { tenantId: TENANT }, category: "userTenants" }),
        );
        expect(m.getVerifiedSessionUser.mock.invocationCallOrder[0]).toBeLessThan(
            m.requireUserWithRole.mock.invocationCallOrder[0]!,
        );
    });
});
