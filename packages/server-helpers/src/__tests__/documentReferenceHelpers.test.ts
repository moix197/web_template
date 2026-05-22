import { describe, it, expect, vi, beforeEach } from "vitest";
import { detachDocumentReference } from "../documentReferenceHelpers";
import type { FileDoc } from "../documentReferenceHelpers";

// DI mocks — Phase 1 makes no DB calls, but we inject them to assert they stay idle.
const mockUpdateItemFromDb = vi.fn();
const mockGetDataFromDb = vi.fn();
const mockModels = {} as any;

// --- Fixture factory ---
function makeFileDoc(overrides?: Partial<FileDoc>): FileDoc {
    return {
        _id: "file-001",
        tenantId: "tenant-001",
        path: "projects/parent-001/images/photo.jpg",
        rootName: "parent-001",
        ...overrides,
    };
}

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

        const result = await detachDocumentReference(file, mockModels);

        expect(result).toEqual({ detached: false, reason: "no-reference" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("returns no-reference when file has no rootName (no heuristic signal possible)", async () => {
        const file = makeFileDoc({
            path: "projects/parent-001/images/photo.jpg",
            rootName: undefined,
        });

        const result = await detachDocumentReference(file, mockModels);

        expect(result).toEqual({ detached: false, reason: "no-reference" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("returns no-reference when path has fewer than 3 parts (heuristic guard)", async () => {
        const file = makeFileDoc({
            path: "projects/photo.jpg",
            rootName: "photo.jpg",
        });

        const result = await detachDocumentReference(file, mockModels);

        expect(result).toEqual({ detached: false, reason: "no-reference" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("returns legacy-deferred when heuristic fires (rootName === pathParts[2]) and no documentRef", async () => {
        // path: "projects/parent-001/contract/file.pdf"
        // pathParts[2] = "contract", rootName = "contract" → heuristic fires
        const file = makeFileDoc({
            path: "projects/parent-001/contract/file.pdf",
            rootName: "contract",
            documentRef: undefined,
        });

        const result = await detachDocumentReference(file, mockModels);

        expect(result).toEqual({ detached: false, reason: "legacy-deferred" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    it("returns legacy-deferred for timeline files (weddings industry pattern)", async () => {
        const file = makeFileDoc({
            path: "weddings/wedding-abc/timeline/schedule.pdf",
            rootName: "timeline",
            tenantId: "tenant-weddings-001",
            documentRef: undefined,
        });

        const result = await detachDocumentReference(file, mockModels);

        expect(result).toEqual({ detached: false, reason: "legacy-deferred" });
        expect(mockUpdateItemFromDb).not.toHaveBeenCalled();
        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });
});
