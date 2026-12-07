import { describe, it, expect, vi, beforeEach } from "vitest";
import { loadReferencedPdf } from "../lib/loadReferencedPdf";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const FILE_ID = "64b7f0c2a1b2c3d4e5f60719";
const ITEM = "64b7f0c2a1b2c3d4e5f60720";
const OTHER_ITEM = "64b7f0c2a1b2c3d4e5f60721";
const OWNER = { tenantId: TENANT, itemId: ITEM };

function makeStoredFile(overrides: Record<string, unknown> = {}) {
    return {
        _id: FILE_ID,
        tenantId: TENANT,
        isDirectory: false,
        mimeType: "application/pdf",
        size: 100,
        path: `${TENANT}/books/${ITEM}/contract/a.pdf`,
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
        const result = await loadReferencedPdf(REFERENCE, OWNER, deps);
        expect(result).toEqual({ ok: true, buffer: Buffer.from("%PDF-1.7") });
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "fileSystem", modelKey: "fileSystems", data: { _id: FILE_ID, tenantId: TENANT } }),
        );
        expect(deps.readStoredFile).toHaveBeenCalledWith(`${TENANT}/books/${ITEM}/contract/a.pdf`, 1000);
        expect(fetchSpy).not.toHaveBeenCalled();
        fetchSpy.mockRestore();
    });

    it.each([
        ["no reference", null],
        ["url-only reference", { url: "https://evil.example/a.pdf" }],
        ["operator fileId", { fileId: { $ne: null } }],
    ])("returns not-found for %s without DB or storage access", async (_label, reference) => {
        expect(await loadReferencedPdf(reference, OWNER, deps)).toEqual({ ok: false, reason: "not-found" });
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
        expect(deps.readStoredFile).not.toHaveBeenCalled();
    });

    it("returns not-found for a file outside the caller's tenant", async () => {
        deps.getDataFromDb.mockResolvedValue([]);
        expect(await loadReferencedPdf(REFERENCE, OWNER, deps)).toEqual({ ok: false, reason: "not-found" });
        expect(deps.readStoredFile).not.toHaveBeenCalled();
    });

    it("accepts a file whose folder category differs from the config key (form rootName)", async () => {
        deps.getDataFromDb.mockResolvedValue([makeStoredFile({ path: `${TENANT}/projects/${ITEM}/contract/a.pdf` })]);
        expect(await loadReferencedPdf(REFERENCE, OWNER, deps)).toEqual(expect.objectContaining({ ok: true }));
    });

    it.each([
        ["another item's folder in the same tenant", `${TENANT}/books/${OTHER_ITEM}/a.pdf`],
        ["another tenant's folder for the same id", `64b7f0c2a1b2c3d4e5f60799/books/${ITEM}/a.pdf`],
        ["a sibling id sharing the item id as prefix", `${TENANT}/books/${ITEM}x/a.pdf`],
        ["the category root", `${TENANT}/books/a.pdf`],
    ])("returns not-found for a file in %s without reading storage", async (_label, path) => {
        deps.getDataFromDb.mockResolvedValue([makeStoredFile({ path })]);
        expect(await loadReferencedPdf(REFERENCE, OWNER, deps)).toEqual({ ok: false, reason: "not-found" });
        expect(deps.readStoredFile).not.toHaveBeenCalled();
    });

    it.each([
        ["directory", { isDirectory: true }, "not-found"],
        ["non-pdf stored type", { mimeType: "application/octet-stream" }, "not-pdf"],
        ["oversized file", { size: 5000 }, "too-large"],
    ])("rejects a %s without reading storage", async (_label, overrides, reason) => {
        deps.getDataFromDb.mockResolvedValue([makeStoredFile(overrides)]);
        expect(await loadReferencedPdf(REFERENCE, OWNER, deps)).toEqual({ ok: false, reason });
        expect(deps.readStoredFile).not.toHaveBeenCalled();
    });
});
