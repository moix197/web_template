import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    detachDocumentReference,
    attachDocumentReference,
} from "../documentReferenceHelpers";
import type { FileDoc, FileMetadata } from "../documentReferenceHelpers";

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

// ---------------------------------------------------------------------------
// Phase 3: attachDocumentReference
// ---------------------------------------------------------------------------

const mockValidate = vi.fn();
const mockConfigs = {
    fileSystem: {
        forms: {
            read: {
                values: [
                    { name: "tenantId" },
                    { name: "documentRef" },
                ],
            },
        },
    },
};

const mockAttachDeps = {
    updateItemFromDb: mockUpdateItemFromDb,
    validateValuesFromDataModelAndReturnOnlyValidOnes: mockValidate,
    configs: mockConfigs,
};

function makeFileMetadata(overrides?: Partial<FileMetadata>): FileMetadata {
    return {
        name: "contract.pdf",
        url: "https://storage.example.com/contract.pdf",
        mimeType: "application/pdf",
        size: 102400,
        uploadedAt: new Date("2026-01-01T00:00:00Z"),
        uploadedBy: "userTenant-001",
        ...overrides,
    };
}

describe("attachDocumentReference", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("happy path: writes parent first, validates, writes filesystem doc, returns attached:true", async () => {
        const documentRef = { parentCollection: "projects", parentId: "parent-001", refKey: "contract" };
        mockUpdateItemFromDb
            .mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 }) // parent write
            .mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 }); // filesystem doc write
        mockValidate.mockReturnValueOnce({ documentRef });

        const result = await attachDocumentReference(
            "file-001",
            "projects",
            "parent-001",
            "contract",
            makeFileMetadata(),
            "tenant-001",
            mockModels,
            mockAttachDeps,
        );

        expect(result).toEqual({ attached: true });

        // Parent written first with $set on documentReferences.contract
        expect(mockUpdateItemFromDb).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                id: "parent-001",
                category: "projects",
                filterValues: { tenantId: "tenant-001" },
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        "documentReferences.contract": expect.any(Object),
                    }),
                }),
            }),
        );

        // Validation called with fileSystem category and documentRef value
        expect(mockValidate).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "fileSystem",
                values: expect.objectContaining({ documentRef: expect.any(Object) }),
            }),
        );

        // Filesystem doc written with validated documentRef
        expect(mockUpdateItemFromDb).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                id: "file-001",
                category: "fileSystem",
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ documentRef }),
                }),
            }),
        );
    });

    it("rollback: filesystem doc write throws → parent rolled back with $unset", async () => {
        mockUpdateItemFromDb
            .mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 }) // parent write succeeds
            .mockRejectedValueOnce(new Error("db failure"))              // filesystem doc throws
            .mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 }); // rollback $unset
        mockValidate.mockReturnValueOnce({
            documentRef: { parentCollection: "projects", parentId: "parent-001", refKey: "contract" },
        });

        const result = await attachDocumentReference(
            "file-001",
            "projects",
            "parent-001",
            "contract",
            makeFileMetadata(),
            "tenant-001",
            mockModels,
            mockAttachDeps,
        );

        expect(result).toEqual({ attached: false, reason: "update-failed" });

        // Rollback: third call must $unset the parent's documentReferences.contract
        expect(mockUpdateItemFromDb).toHaveBeenNthCalledWith(
            3,
            expect.objectContaining({
                id: "parent-001",
                customUpdateField: { $unset: { "documentReferences.contract": "" } },
            }),
        );
    });

    it("parent-not-found: first updateItemFromDb returns matchedCount:0 → no filesystem write", async () => {
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 0, modifiedCount: 0 });

        const result = await attachDocumentReference(
            "file-001",
            "projects",
            "parent-001",
            "contract",
            makeFileMetadata(),
            "tenant-001",
            mockModels,
            mockAttachDeps,
        );

        expect(result).toEqual({ attached: false, reason: "parent-not-found" });
        expect(mockUpdateItemFromDb).toHaveBeenCalledTimes(1);
        expect(mockValidate).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// Phase 3: detachDocumentReference — fast-path (documentRef present)
// ---------------------------------------------------------------------------

describe("detachDocumentReference — Phase 3 fast-path (documentRef present)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("happy path: reads documentRef, queries parent, unsets ref, returns documentRef reason", async () => {
        const file = makeFileDoc({
            _id: "file-001",
            tenantId: "tenant-001",
            path: "projects/parent-001/contract/contract.pdf",
            documentRef: { parentCollection: "projects", parentId: "parent-001", refKey: "contract" },
        });

        mockGetDataFromDb.mockResolvedValueOnce([makeParentDoc()]);
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: true, reason: "documentRef" });

        expect(mockGetDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    _id: "parent-001",
                    tenantId: "tenant-001",
                }),
            }),
        );

        expect(mockUpdateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: { $unset: { "documentReferences.contract": "" } },
                filterValues: { tenantId: "tenant-001" },
            }),
        );
    });

    it("fast-path idempotency: matchedCount:1, modifiedCount:0 → still returns documentRef", async () => {
        const file = makeFileDoc({
            _id: "file-001",
            tenantId: "tenant-001",
            documentRef: { parentCollection: "projects", parentId: "parent-001", refKey: "contract" },
        });

        mockGetDataFromDb.mockResolvedValueOnce([makeParentDoc()]);
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 0 });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: true, reason: "documentRef" });
    });

    it("fast-path orphan: updateItemFromDb returns matchedCount:0 → update-failed, does not throw", async () => {
        const file = makeFileDoc({
            _id: "file-001",
            tenantId: "tenant-001",
            documentRef: { parentCollection: "projects", parentId: "parent-001", refKey: "contract" },
        });

        mockGetDataFromDb.mockResolvedValueOnce([makeParentDoc()]);
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 0, modifiedCount: 0 });

        await expect(
            detachDocumentReference(file, mockModels, mockDeps),
        ).resolves.toEqual({ detached: false, reason: "update-failed" });
    });

    it("fast-path id-mismatch: parent.documentReferences[refKey].fileId !== file._id → updateItemFromDb NOT called", async () => {
        const file = makeFileDoc({
            _id: "file-001",
            tenantId: "tenant-001",
            documentRef: { parentCollection: "projects", parentId: "parent-001", refKey: "contract" },
        });

        mockGetDataFromDb.mockResolvedValueOnce([
            makeParentDoc({
                documentReferences: { contract: { fileId: "file-DIFFERENT" } },
            }),
        ]);

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: false, reason: "id-mismatch" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// Phase 3: legacy regression guard — files without documentRef still use legacy path
// ---------------------------------------------------------------------------

describe("detachDocumentReference — Phase 3 legacy regression guard", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("file with no documentRef fires heuristic and returns legacy-fallback", async () => {
        // rootName === pathParts[2] → heuristic fires; no documentRef → legacy path
        const file = makeFileDoc({
            _id: "file-legacy-001",
            tenantId: "tenant-001",
            path: "projects/parent-001/contract/contract.pdf",
            rootName: "contract",
            documentRef: undefined,
        });

        mockGetDataFromDb.mockResolvedValueOnce([
            makeParentDoc({ documentReferences: { contract: { fileId: "file-legacy-001" } } }),
        ]);
        mockUpdateItemFromDb.mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 });

        const result = await detachDocumentReference(file, mockModels, mockDeps);

        expect(result).toEqual({ detached: true, reason: "legacy-fallback" });
        // getDataFromDb IS called — proves the legacy path runs
        expect(mockGetDataFromDb).toHaveBeenCalled();
    });
});
