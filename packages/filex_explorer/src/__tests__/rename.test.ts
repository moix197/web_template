import { describe, it, expect, vi, beforeEach } from "vitest";

const fileSystemModel = { findOne: vi.fn(), findById: vi.fn() };

vi.mock("../../config", () => ({
    getFileExplorerConfig: () => ({ fileSystemModel, enviroment: "local" }),
}));
vi.mock("../utils/helpers", () => ({
    renameLocal: vi.fn().mockResolvedValue("docs/new.txt"),
    renameSupabase: vi.fn(),
    updateChildrenPathRecursive: vi.fn(),
}));

import { rename } from "../server/rename";
import { renameLocal } from "../utils/helpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const OWNER_ITEM = "64b7f0c2a1b2c3d4e5f6071a";
const OTHER_ITEM = "64b7f0c2a1b2c3d4e5f6071b";
const FOLDER = "64b7f0c2a1b2c3d4e5f6071c";

/** Merges deliberately invalid input over a valid argument object, keeping the call site's type. */
function untrusted<T extends object>(valid: T, invalid: Record<string, unknown>): T {
    return Object.assign({}, valid, invalid);
}

function makeFileItem(overrides: Record<string, unknown> = {}) {
    return {
        _id: ITEM,
        tenantId: TENANT,
        name: "old.txt",
        path: `${TENANT}/books/${OWNER_ITEM}/old.txt`,
        parentId: FOLDER,
        isDirectory: false,
        status: "active",
        save: vi.fn().mockResolvedValue(undefined),
        ...overrides,
    };
}

describe("fileSystem rename", () => {
    beforeEach(() => vi.clearAllMocks());

    it("looks the item up by id AND tenantId", async () => {
        fileSystemModel.findOne.mockResolvedValue(makeFileItem());
        await rename({ id: ITEM, tenantId: TENANT, newName: "new.txt" });
        expect(fileSystemModel.findOne).toHaveBeenCalledWith({ _id: ITEM, tenantId: TENANT });
        expect(fileSystemModel.findById).not.toHaveBeenCalled();
    });

    it("fails without renaming when the item belongs to another tenant", async () => {
        fileSystemModel.findOne.mockResolvedValue(null);
        await expect(rename({ id: ITEM, tenantId: TENANT, newName: "new.txt" })).rejects.toThrow();
        expect(renameLocal).not.toHaveBeenCalled();
    });

    it.each(["../../etc/passwd", "a/b", "a\\b", "..", "", "x".repeat(256)])(
        "rejects unsafe name %j",
        async (newName) => {
            await expect(rename({ id: ITEM, tenantId: TENANT, newName })).rejects.toThrow();
            expect(fileSystemModel.findOne).not.toHaveBeenCalled();
        },
    );

    it("rejects non-ObjectId ids", async () => {
        await expect(rename(untrusted({ id: ITEM, tenantId: TENANT, newName: "a" }, { id: { $ne: null } }))).rejects.toThrow();
        expect(fileSystemModel.findOne).not.toHaveBeenCalled();
    });

    it.each([
        ["category root folder", `${TENANT}/books`],
        ["item root folder", `${TENANT}/books/${OWNER_ITEM}`],
        ["entry without the tenant prefix", `books/${OWNER_ITEM}/old.txt`],
        ["entry of another tenant's path", `64b7f0c2a1b2c3d4e5f600ff/books/${OWNER_ITEM}/old.txt`],
    ])("refuses to rename a %s", async (_label, path) => {
        fileSystemModel.findOne.mockResolvedValue(makeFileItem({ path, isDirectory: true }));

        await expect(rename({ id: ITEM, tenantId: TENANT, newName: "renamed" })).rejects.toThrow(/can't be renamed/);
        expect(renameLocal).not.toHaveBeenCalled();
    });

    it("refuses an ObjectId-shaped new name (could pose as another item's folder)", async () => {
        await expect(rename({ id: ITEM, tenantId: TENANT, newName: OTHER_ITEM })).rejects.toThrow(/Invalid name/);
        expect(fileSystemModel.findOne).not.toHaveBeenCalled();
    });

    it("refuses a name an existing sibling already has", async () => {
        const item = makeFileItem();
        fileSystemModel.findOne
            .mockResolvedValueOnce(item)
            .mockResolvedValueOnce({ _id: "64b7f0c2a1b2c3d4e5f6071d", name: "taken.txt" });

        await expect(rename({ id: ITEM, tenantId: TENANT, newName: "taken.txt" })).rejects.toThrow(/already exists/);
        expect(fileSystemModel.findOne).toHaveBeenLastCalledWith({ tenantId: TENANT, parentId: FOLDER, name: "taken.txt" });
        expect(renameLocal).not.toHaveBeenCalled();
        expect(item.save).not.toHaveBeenCalled();
    });

    it("renames an entry inside an item folder", async () => {
        const item = makeFileItem();
        fileSystemModel.findOne.mockResolvedValueOnce(item).mockResolvedValueOnce(null);

        await rename({ id: ITEM, tenantId: TENANT, newName: "new.txt" });

        expect(renameLocal).toHaveBeenCalledWith(item, "new.txt");
        expect(item.save).toHaveBeenCalled();
    });
});
