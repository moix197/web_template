import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ObjectId } from "mongodb";

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({})),
}));

import {
    updateItemFromDb,
    deleteItemFromDb,
    findOneAndUpdateInDb,
    updateManyInDb,
} from "../../server/crud";
import { resetTenantWriteWarnings } from "../../utils/tenantWriteGuard";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";

function makeModel({ tenantScoped = true } = {}) {
    return {
        schema: {
            path: vi.fn((p: string) =>
                p === "tenantId" && tenantScoped ? {} : undefined,
            ),
        },
        updateOne: vi.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }),
        deleteOne: vi.fn().mockResolvedValue({ deletedCount: 1 }),
        findOneAndUpdate: vi.fn().mockResolvedValue({ _id: ITEM }),
        updateMany: vi.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }),
    };
}

describe("tenant-scoped write guard", () => {
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        resetTenantWriteWarnings();
        warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        warn.mockRestore();
    });

    it("warns (once) but still writes when tenantId is missing", async () => {
        const tasks = makeModel();
        const args = { id: ITEM, category: "tasks", data: { status: "active" }, models: { tasks } };
        await updateItemFromDb(args);
        await updateItemFromDb(args);
        expect(tasks.updateOne).toHaveBeenCalledTimes(2);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('updateItemFromDb("tasks")');
    });

    it("does not warn when tenantId is in the filter", async () => {
        const tasks = makeModel();
        await updateItemFromDb({
            id: ITEM,
            category: "tasks",
            data: {},
            models: { tasks },
            filterValues: { tenantId: TENANT },
        });
        expect(warn).not.toHaveBeenCalled();
    });

    it("does not warn for models without a tenantId path", async () => {
        const users = makeModel({ tenantScoped: false });
        await updateItemFromDb({ id: ITEM, category: "users", data: {}, models: { users } });
        expect(warn).not.toHaveBeenCalled();
    });

    it("does not warn in production", async () => {
        vi.stubEnv("NODE_ENV", "production");
        const tasks = makeModel();
        await updateItemFromDb({ id: ITEM, category: "tasks", data: {}, models: { tasks } });
        expect(warn).not.toHaveBeenCalled();
        expect(tasks.updateOne).toHaveBeenCalled();
    });

    it("DB_STRICT_TENANT_WRITES=true throws before writing", async () => {
        vi.stubEnv("DB_STRICT_TENANT_WRITES", "true");
        const tasks = makeModel();
        await expect(
            updateItemFromDb({ id: ITEM, category: "tasks", data: {}, models: { tasks } }),
        ).rejects.toThrow(/without tenantId/);
        expect(tasks.updateOne).not.toHaveBeenCalled();
        await expect(
            deleteItemFromDb({ id: ITEM, category: "tasks", models: { tasks } }),
        ).rejects.toThrow(/without tenantId/);
        expect(tasks.deleteOne).not.toHaveBeenCalled();
        await expect(
            findOneAndUpdateInDb({ category: "tasks", filter: { _id: ITEM }, update: {}, models: { tasks } }),
        ).rejects.toThrow(/without tenantId/);
        expect(tasks.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("deleteItemFromDb scopes by optional filterValues and keeps _id authoritative", async () => {
        const tasks = makeModel();
        await deleteItemFromDb({
            id: ITEM,
            category: "tasks",
            models: { tasks },
            filterValues: { tenantId: TENANT, _id: "aaaaaaaaaaaaaaaaaaaaaaaa" },
        });
        expect(tasks.deleteOne).toHaveBeenCalledWith({
            tenantId: TENANT,
            _id: new ObjectId(ITEM),
        });
        expect(warn).not.toHaveBeenCalled();
    });

    it("deleteItemFromDb without filterValues keeps the _id-only filter", async () => {
        const tasks = makeModel();
        await deleteItemFromDb({ id: ITEM, category: "tasks", models: { tasks } });
        expect(tasks.deleteOne).toHaveBeenCalledWith({ _id: new ObjectId(ITEM) });
    });
});

describe("updateManyInDb", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("runs $set with the given tenant-scoped filter", async () => {
        const presets = makeModel();
        await updateManyInDb({
            category: "filterPresets",
            filter: { tenantId: TENANT, isDefault: true },
            update: { isDefault: false },
            models: { filterPresets: presets },
        });
        expect(presets.updateMany).toHaveBeenCalledWith(
            { tenantId: TENANT, isDefault: true },
            { $set: { isDefault: false } },
            { runValidators: true },
        );
    });

    it("rejects an empty filter (no match-all update)", async () => {
        const presets = makeModel();
        await expect(
            updateManyInDb({ category: "filterPresets", filter: {}, update: {}, models: { filterPresets: presets } }),
        ).rejects.toThrow(/non-empty filter/);
        expect(presets.updateMany).not.toHaveBeenCalled();
    });

    it("DB_STRICT_TENANT_WRITES=true throws before writing without tenantId", async () => {
        vi.stubEnv("DB_STRICT_TENANT_WRITES", "true");
        const presets = makeModel();
        await expect(
            updateManyInDb({
                category: "filterPresets",
                filter: { isDefault: true },
                update: { isDefault: false },
                models: { filterPresets: presets },
            }),
        ).rejects.toThrow(/without tenantId/);
        expect(presets.updateMany).not.toHaveBeenCalled();
    });
});
