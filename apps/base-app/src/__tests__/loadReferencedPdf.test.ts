import { describe, it, expect, vi, beforeEach } from "vitest";
import { loadReferencedPdf } from "../lib/loadReferencedPdf";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const FILE_ID = "64b7f0c2a1b2c3d4e5f60719";

function makeStoredFile(overrides: Record<string, unknown> = {}) {
    return {
        _id: FILE_ID,
        tenantId: TENANT,
        isDirectory: false,
        mimeType: "application/pdf",
        size: 100,
        path: `${TENANT}/books/x/contract/a.pdf`,
        ...overrides,
    };
}

function makeDeps() {
    return {
        getDataFromDb: vi.fn().mockResolvedValue([makeStoredFile()]),
        readStoredFile: vi.fn().mockResolvedValue(Buffer.from("%PDF-1.7")),
        models: {},
        maxBytes: 1000,
    };
}

// A reference whose url points at an internal host: it must never be fetched.
const REFERENCE = { fileId: FILE_ID, url: "http://169.254.169.254/latest/meta-data", mimeType: "application/pdf" };

describe("loadReferencedPdf", () => {
    let deps: ReturnType<typeof makeDeps>;
    beforeEach(() => {
        deps = makeDeps();
    });

    it("reads the tenant's stored file by path, ignoring the reference url", async () => {
        const fetchSpy = vi.spyOn(globalThis, "fetch");
        const result = await loadReferencedPdf(REFERENCE, TENANT, deps);
        expect(result).toEqual({ ok: true, buffer: Buffer.from("%PDF-1.7") });
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "fileSystem", modelKey: "fileSystems", data: { _id: FILE_ID, tenantId: TENANT } }),
        );
        expect(deps.readStoredFile).toHaveBeenCalledWith(`${TENANT}/books/x/contract/a.pdf`, 1000);
        expect(fetchSpy).not.toHaveBeenCalled();
        fetchSpy.mockRestore();
    });

    it.each([
        ["no reference", null],
        ["url-only reference", { url: "https://evil.example/a.pdf" }],
        ["operator fileId", { fileId: { $ne: null } }],
    ])("returns not-found for %s without DB or storage access", async (_label, reference) => {
        expect(await loadReferencedPdf(reference, TENANT, deps)).toEqual({ ok: false, reason: "not-found" });
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
        expect(deps.readStoredFile).not.toHaveBeenCalled();
    });

    it("returns not-found for a file outside the caller's tenant", async () => {
        deps.getDataFromDb.mockResolvedValue([]);
        expect(await loadReferencedPdf(REFERENCE, TENANT, deps)).toEqual({ ok: false, reason: "not-found" });
        expect(deps.readStoredFile).not.toHaveBeenCalled();
    });

    it.each([
        ["directory", { isDirectory: true }, "not-found"],
        ["non-pdf stored type", { mimeType: "application/octet-stream" }, "not-pdf"],
        ["oversized file", { size: 5000 }, "too-large"],
    ])("rejects a %s without reading storage", async (_label, overrides, reason) => {
        deps.getDataFromDb.mockResolvedValue([makeStoredFile(overrides)]);
        expect(await loadReferencedPdf(REFERENCE, TENANT, deps)).toEqual({ ok: false, reason });
        expect(deps.readStoredFile).not.toHaveBeenCalled();
    });
});
