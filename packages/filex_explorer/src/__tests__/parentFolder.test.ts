import { describe, it, expect, vi, beforeEach } from "vitest";

const { findOrCreateDocument } = vi.hoisted(() => ({ findOrCreateDocument: vi.fn() }));

vi.mock("../../config", () => ({
    getFileExplorerConfig: () => ({ findOrCreateDocument, fileSystemModel: {} }),
    getStorageClient: vi.fn(),
}));

import { getOrCreateParentFolder } from "../utils/helpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const ROOT_ID = "64b7f0c2a1b2c3d4e5f6071a";

describe("getOrCreateParentFolder", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    it("builds the item folder under the root folder's path", async () => {
        findOrCreateDocument
            .mockResolvedValueOnce({ _id: ROOT_ID, path: `${TENANT}/books`, tenantId: TENANT })
            .mockResolvedValueOnce({ _id: ITEM, path: `${TENANT}/books/${ITEM}`, tenantId: TENANT });

        const folder = await getOrCreateParentFolder("books", ITEM, TENANT);

        expect(folder).toEqual({ _id: ITEM, name: ITEM, path: `${TENANT}/books/${ITEM}`, isDirectory: true });
        expect(findOrCreateDocument).toHaveBeenLastCalledWith(
            {},
            expect.objectContaining({ path: `${TENANT}/books/${ITEM}`, parentId: ROOT_ID, tenantId: TENANT }),
            expect.anything(),
        );
    });

    // Regression: a failed save used to come back as the "folder", so the
    // child path became `undefined/<id>`.
    it("fails cleanly when the folder can't be saved", async () => {
        findOrCreateDocument.mockRejectedValueOnce(new Error("E11000 duplicate key"));

        await expect(getOrCreateParentFolder("books", ITEM, TENANT)).rejects.toThrow(
            /couldn't prepare the destination folder/,
        );
        expect(findOrCreateDocument).toHaveBeenCalledTimes(1);
    });

    it("rejects a stored folder without a path", async () => {
        findOrCreateDocument.mockResolvedValueOnce({ _id: ROOT_ID, tenantId: TENANT });

        await expect(getOrCreateParentFolder("books", ITEM, TENANT)).rejects.toThrow(
            /couldn't prepare the destination folder/,
        );
        expect(findOrCreateDocument).toHaveBeenCalledTimes(1);
    });
});
