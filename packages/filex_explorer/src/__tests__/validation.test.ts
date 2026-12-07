import { describe, it, expect, vi, beforeEach } from "vitest";

const download = vi.fn();
vi.mock("../../config", () => ({
    getFileExplorerConfig: () => ({ enviroment: "supabase", bucketName: "files" }),
    getStorageClient: () => ({ storage: { from: () => ({ download }) } }),
}));
import {
    assertValidFolderTarget,
    getMaxUploadBytes,
    getStoredMimeType,
    isSafeStorageSegment,
    isWithinFolder,
} from "../utils/validation";
import { isSafeStoragePath, readStoredFile } from "../server/readStoredFile";

const ITEM = "64b7f0c2a1b2c3d4e5f60719";

describe("isSafeStorageSegment", () => {
    it.each(["contract", "timeline", "books", "payment_methods-2"])("accepts %s", (v) => {
        expect(isSafeStorageSegment(v)).toBe(true);
    });

    it.each(["", "a.b", "..", "a/b", "a\\b", "$set", "a b", "x".repeat(65), null, { $ne: 1 }])(
        "rejects %s",
        (v) => {
            expect(isSafeStorageSegment(v)).toBe(false);
        },
    );
});

describe("assertValidFolderTarget", () => {
    it("accepts a category with or without an ObjectId item", () => {
        expect(() => assertValidFolderTarget("books", ITEM)).not.toThrow();
        expect(() => assertValidFolderTarget("books", "")).not.toThrow();
        expect(() => assertValidFolderTarget("", "")).not.toThrow();
    });

    it.each([
        ["traversal category", "../other", ITEM],
        ["slash category", "books/x", ITEM],
        ["non-ObjectId item", "books", "../../x"],
        ["operator item", "books", { $ne: null }],
        ["item without category", "", ITEM],
    ])("rejects %s", (_label, category, itemId) => {
        expect(() => assertValidFolderTarget(category, itemId)).toThrow();
    });
});

describe("isWithinFolder", () => {
    it("accepts the root itself and nested paths", () => {
        expect(isWithinFolder("t/books/1", "t/books/1")).toBe(true);
        expect(isWithinFolder("t/books/1/sub", "t/books/1")).toBe(true);
    });

    it("rejects sibling prefixes and other roots", () => {
        expect(isWithinFolder("t/books/12", "t/books/1")).toBe(false);
        expect(isWithinFolder("t/other/1", "t/books/1")).toBe(false);
        expect(isWithinFolder("t/books/1", "")).toBe(false);
    });
});

describe("getMaxUploadBytes", () => {
    it("defaults to 25 MiB and honours a positive UPLOAD_MAX_BYTES", () => {
        expect(getMaxUploadBytes({})).toBe(25 * 1024 * 1024);
        expect(getMaxUploadBytes({ UPLOAD_MAX_BYTES: "1000" })).toBe(1000);
        expect(getMaxUploadBytes({ UPLOAD_MAX_BYTES: "-1" })).toBe(25 * 1024 * 1024);
        expect(getMaxUploadBytes({ UPLOAD_MAX_BYTES: "abc" })).toBe(25 * 1024 * 1024);
    });
});

describe("getStoredMimeType", () => {
    it("keeps allowlisted types", () => {
        expect(getStoredMimeType("application/pdf")).toBe("application/pdf");
        expect(getStoredMimeType("IMAGE/PNG")).toBe("image/png");
    });

    it.each(["text/html", "image/svg+xml", "application/javascript", "", undefined])(
        "stores %s as octet-stream",
        (type) => {
            expect(getStoredMimeType(type)).toBe("application/octet-stream");
        },
    );
});

describe("isSafeStoragePath", () => {
    it("accepts relative storage keys", () => {
        expect(isSafeStoragePath("tenant/books/1/file.pdf")).toBe(true);
    });

    it.each(["", "/etc/passwd", "a/../b", "a//b", "a\\b", "./a", null])("rejects %s", (p) => {
        expect(isSafeStoragePath(p)).toBe(false);
    });
});

describe("readStoredFile", () => {
    beforeEach(() => download.mockReset());

    it("downloads by storage key from the configured bucket", async () => {
        download.mockResolvedValue({ data: new Blob(["%PDF-1"]), error: null });
        const buf = await readStoredFile("t/books/1/a.pdf", 100);
        expect(download).toHaveBeenCalledWith("t/books/1/a.pdf");
        expect(buf.toString()).toBe("%PDF-1");
    });

    it("rejects a traversal path without touching storage", async () => {
        await expect(readStoredFile("t/../other/a.pdf", 100)).rejects.toThrow();
        expect(download).not.toHaveBeenCalled();
    });

    it("rejects files above the byte cap", async () => {
        download.mockResolvedValue({ data: new Blob(["x".repeat(20)]), error: null });
        await expect(readStoredFile("t/a.pdf", 10)).rejects.toThrow("too large");
    });
});
