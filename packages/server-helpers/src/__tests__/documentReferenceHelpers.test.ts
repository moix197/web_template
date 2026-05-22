import { describe, it, expect, vi, beforeEach } from "vitest";
import { detachDocumentReference } from "../documentReferenceHelpers";
import type { FileDoc } from "../documentReferenceHelpers";

// DI mocks — injected so tests can assert call/no-call behaviour without vi.mock.
const mockUpdateItemFromDb = vi.fn();
const mockGetDataFromDb = vi.fn();
const mockModels = {} as any;

const mockDeps = {
    getDataFromDb: mockGetDataFromDb,
    updateItemFromDb: mockUpdateItemFromDb,
};

// --- Fixture factories ---

function makeFileDoc(overrides?: Partial<FileDoc>): FileDoc {
    return {
        _id: "file-001",
        tenantId: "tenant-001",
        path: "projects/parent-001/images/photo.jpg",
        rootName: "parent-001",
        ...overrides,
    };
}

function makeParentDoc(overrides?: Record<string, any>): Record<string, any> {
    return {
        _id: "parent-001",
        tenantId: "tenant-001",
        documentReferences: {
            contract: { fileId: "file-001" },
        },
        ...overrides,
    };
}

// ---------------------------------------------------------------------------
// Phase 1: no-op paths
// ---------------------------------------------------------------------------

describe("detachDocumentReference — Phase 1 no-op paths", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns no-reference when file has no documentRef and heuristic does not fire", async () => {
        // rootName !== pathParts[2]: "parent-001" !== "images" → heuristic off
        const file = makeFileDoc({
            path: "projects/parent-001/images/photo.jpg",
            rootName: "parent-001",
        });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: false, reason: "no-reference" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("returns no-reference when file has no rootName (no heuristic signal possible)", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/images/photo.jpg",
            rootName: undefined,
        });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: false, reason: "no-reference" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("returns no-reference when path has fewer than 3 parts (heuristic guard)", async () => {
        const file = makeFileDoc({
            path: "projects/photo.jpg",
            rootName: "photo.jpg",
        });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: false, reason: "no-reference" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("calls getDataFromDb (heuristic fires) and succeeds when parent matches", async () => {
        // path: "projects/parent-001/contract/file.pdf"
        // pathParts[2] = "contract", rootName = "contract" → heuristic fires
        const file = makeFileDoc({
            path: "projects/parent-001/contract/file.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
            documentRef: undefined,
        });

        mockGetDataFromDb.mockResolvedValueOnce([makeParentDoc()]);
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: true, reason: "legacy-fallback" });
    });

    it("calls getDataFromDb (heuristic fires) for timeline files (weddings industry pattern)", async () => {
        const file = makeFileDoc({
            path: "weddings/wedding-abc/timeline/schedule.pdf",
            rootName: "timeline",
            tenantId: "tenant-weddings-001",
            _id: "file-timeline-001",
            documentRef: undefined,
        });

        mockGetDataFromDb.mockResolvedValueOnce([
            makeParentDoc({
                _id: "wedding-abc",
                tenantId: "tenant-weddings-001",
                documentReferences: { timeline: { fileId: "file-timeline-001" } },
            }),
        ]);
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: true, reason: "legacy-fallback" });
    });
});

// ---------------------------------------------------------------------------
// Phase 2: legacy-fallback branch
// ---------------------------------------------------------------------------

describe("detachDocumentReference — Phase 2 legacy-fallback branch", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("happy path: queries parent with tenantId, calls $unset, returns legacy-fallback", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
            documentRef: undefined,
        });

        mockGetDataFromDb.mockResolvedValueOnce([makeParentDoc()]);
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: true, reason: "legacy-fallback" });

        // Assert getDataFromDb was called with a filter containing _id and tenantId.
        expect(mockGetDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    _id: "parent-001",
                    tenantId: "tenant-001",
                }),
            }),
        );

        // Assert updateItemFromDb was called with the correct $unset operator.
        expect(mockUpdateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: { $unset: { "documentReferences.contract": "" } },
            }),
        );
    });

    it("id-mismatch: parent found but fileId does not match — updateItemFromDb NOT called", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
        });

        // Parent references a DIFFERENT file.
        mockGetDataFromDb.mockResolvedValueOnce([
            makeParentDoc({
                documentReferences: { contract: { fileId: "file-OTHER" } },
            }),
        ]);

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: false, reason: "not-found-on-parent" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
    });

    it("orphaned parent: getDataFromDb returns [] — updateItemFromDb NOT called", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
        });

        mockGetDataFromDb.mockResolvedValueOnce([]);

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: false, reason: "not-found-on-parent" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
    });

    it("race: matchedCount 0 — returns update-failed, does NOT throw", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
        });

        mockGetDataFromDb.mockResolvedValueOnce([makeParentDoc()]);
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 0, modifiedCount: 0 });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: false, reason: "update-failed" });
        await expect(
            detachDocumentReference(file, mockModels, {
                getDataFromDb: vi.fn().mockResolvedValueOnce([makeParentDoc()]),
                updateItemFromDb: vi.fn().mockResolvedValueOnce({ matchedCount: 0, modifiedCount: 0 }),
            }),
        ).resolves.not.toThrow();
    });

    it("updateItemFromDb throws — returns update-failed, does NOT re-throw", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
        });

        mockGetDataFromDb.mockResolvedValueOnce([makeParentDoc()]);
        mockUpdateItemFromDb.mockRejectedValueOnce(new Error("network timeout"));

        const resultPromise = detachDocumentReference(file, mockModels, mockDeps);

        await expect(resultPromise).resolves.toEqual({
            detached: false,
            reason: "update-failed",
        });
    });

    it("getDataFromDb throws — returns update-failed, does NOT re-throw", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
        });

        mockGetDataFromDb.mockRejectedValueOnce(new Error("network timeout"));

        const resultPromise = detachDocumentReference(file, mockModels, mockDeps);

        await expect(resultPromise).resolves.toEqual({
            detached: false,
            reason: "update-failed",
        });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
    });

    it("idempotency: matchedCount 1, modifiedCount 0 — returns legacy-fallback (field already absent)", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
        });

        mockGetDataFromDb.mockResolvedValueOnce([makeParentDoc()]);
        // modifiedCount 0 means field was already unset; matchedCount 1 = doc found = idempotent success.
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 0 });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: true, reason: "legacy-fallback" });
    });

    it("tenant-mismatch: parent tenantId differs from file tenantId — updateItemFromDb NOT called", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            _id: "file-001",
            tenantId: "tenant-001",
        });

        // Simulate a parent doc with a DIFFERENT tenantId returned despite the filter
        // (defence-in-depth check after retrieval).
        mockGetDataFromDb.mockResolvedValueOnce([
            makeParentDoc({ tenantId: "tenant-EVIL" }),
        ]);

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: false, reason: "tenant-mismatch" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
    });
});
