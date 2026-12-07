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

/** Merges deliberately invalid input over a valid argument object, keeping the call site's type. */
function untrusted<T extends object>(valid: T, invalid: Record<string, unknown>): T {
    return Object.assign({}, valid, invalid);
}

function makeFileItem(overrides: Record<string, unknown> = {}) {
    return {
        _id: ITEM,
        tenantId: TENANT,
        name: "old.txt",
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
});
