import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/db/server", async (importOriginal) => ({
    isUnconstrainedFilter: (await importOriginal<typeof import("@moix197/db/server")>()).isUnconstrainedFilter,
    updateItemFromDb: vi.fn().mockResolvedValue({ acknowledged: true }),
    updateDocument: vi.fn().mockResolvedValue({ acknowledged: true }),
    isTenantScopedModel: vi.fn(
        (model: { schema?: { path?: (p: string) => unknown } } | undefined) =>
            Boolean(model?.schema?.path?.("tenantId")),
    ),
}));

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

import { updateItemFromDb, updateDocument } from "@moix197/db/server";
import { buildHookWriteFilter, updateItemFromHook } from "../hookWrites";

function updateResult(matchedCount: number) {
    return { acknowledged: true, matchedCount, modifiedCount: matchedCount, upsertedCount: 0, upsertedId: null };
}
import { runConfigActions } from "../../addValuesFromConfig";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const OTHER_TENANT = "64b7f0c2a1b2c3d4e5f60799";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const PROJECT = "64b7f0c2a1b2c3d4e5f6071a";

function makeModel(tenantScoped = true) {
    return {
        // never reached: updateItemFromDb / updateDocument are mocked
        updateOne: vi.fn(async () => updateResult(1)),
        schema: { path: (p: string) => (tenantScoped && p === "tenantId" ? {} : undefined) },
    };
}

function makeModels() {
    return { weddings: makeModel(), tasks: makeModel(), tenants: makeModel(false) };
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("buildHookWriteFilter", () => {
    it("keeps the whole hook filter and pins tenant-scoped models to the tenant", () => {
        expect(
            buildHookWriteFilter({
                filter: { scopeId: PROJECT, kind: "edit" },
                category: "weddings",
                model: makeModel(),
                tenantId: TENANT,
            }),
        ).toEqual({ scopeId: PROJECT, kind: "edit", tenantId: TENANT });
    });

    it("server tenant wins over a tenantId in the hook filter", () => {
        const out = buildHookWriteFilter({
            filter: { _id: ITEM, tenantId: OTHER_TENANT },
            category: "tasks",
            model: makeModel(),
            tenantId: TENANT,
        });
        expect(out.tenantId).toBe(TENANT);
    });

    it("fails closed for a target model without a tenantId path (unscoped write)", () => {
        expect(() =>
            buildHookWriteFilter({ filter: { _id: ITEM }, category: "tenants", model: makeModel(false), tenantId: TENANT }),
        ).toThrow(/non-tenant category "tenants"/);
    });

    it("updateItemFromHook does not write to a non-tenant model", async () => {
        await expect(
            updateItemFromHook({ category: "tenants", data: { x: 1 }, models: makeModels(), filter: { _id: ITEM } }, TENANT),
        ).rejects.toThrow(/non-tenant/);
        expect(updateItemFromDb).not.toHaveBeenCalled();
        expect(updateDocument).not.toHaveBeenCalled();
    });

    it.each([
        ["empty", {}],
        ["undefined value", { _id: undefined }],
        ["null value", { scopeId: null }],
        ["missing", undefined],
        ["empty $or", { $or: [] }],
        ["empty $and", { $and: [] }],
        ["empty $nor", { $nor: [] }],
        ["$or with a match-all branch", { $or: [{}, { scopeId: PROJECT }] }],
        ["nested empty $and", { $and: [{ $or: [] }] }],
    ])("fails closed on an %s filter", (_label, filter) => {
        expect(() =>
            buildHookWriteFilter({ filter, category: "tasks", model: makeModel(), tenantId: TENANT }),
        ).toThrow();
    });

    it("refuses a tenant-scoped write without a tenant", () => {
        expect(() =>
            buildHookWriteFilter({ filter: { _id: ITEM }, category: "tasks", model: makeModel(), tenantId: undefined }),
        ).toThrow();
    });

    it("refuses system categories", () => {
        expect(() =>
            buildHookWriteFilter({ filter: { _id: ITEM }, category: "system.plans", model: undefined, tenantId: TENANT }),
        ).toThrow();
    });
});

describe("updateItemFromHook", () => {
    it("writes by _id with the rest of the filter and the tenant as constraints", async () => {
        const models = makeModels();
        await updateItemFromHook(
            { category: "tasks", data: { dueAt: 1 }, models, filter: { _id: ITEM, kind: "edit" } },
            TENANT,
        );
        expect(updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                id: ITEM,
                category: "tasks",
                modelKey: "tasks",
                filterValues: { kind: "edit", tenantId: TENANT },
            }),
        );
        expect(updateDocument).not.toHaveBeenCalled();
    });

    it("writes by the full filter when the hook filter has no _id", async () => {
        const models = makeModels();
        await updateItemFromHook(
            { category: "weddings", data: { title: "x" }, models, filter: { scopeId: PROJECT } },
            TENANT,
        );
        expect(updateDocument).toHaveBeenCalledWith(
            models.weddings,
            { scopeId: PROJECT, tenantId: TENANT },
            { title: "x" },
            null,
            null,
        );
        expect(updateItemFromDb).not.toHaveBeenCalled();
    });

    it("uses modelKey to pick the model", async () => {
        const models = makeModels();
        await updateItemFromHook(
            { category: "wedding_tasks", modelKey: "tasks", data: {}, models, filter: { _id: ITEM } },
            TENANT,
        );
        expect(updateItemFromDb).toHaveBeenCalledWith(expect.objectContaining({ modelKey: "tasks" }));
    });

    it("never writes with an unresolved filter", async () => {
        await expect(
            updateItemFromHook({ category: "tasks", data: {}, models: makeModels(), filter: { _id: undefined } }, TENANT),
        ).rejects.toThrow();
        expect(updateItemFromDb).not.toHaveBeenCalled();
        expect(updateDocument).not.toHaveBeenCalled();
    });

    it("warns with category and tenant (no document contents) when nothing matched", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.mocked(updateDocument).mockResolvedValueOnce(updateResult(0));
        await updateItemFromHook(
            { category: "weddings", data: { secret: "s3cr3t" }, models: makeModels(), filter: { scopeId: PROJECT } },
            TENANT,
        );
        expect(warn).toHaveBeenCalledTimes(1);
        const message = String(warn.mock.calls[0][0]);
        expect(message).toContain('"weddings"');
        expect(message).toContain(TENANT);
        expect(message).not.toContain("s3cr3t");
        warn.mockRestore();
    });

    it("does not warn when a document matched", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.mocked(updateItemFromDb).mockResolvedValueOnce(updateResult(1));
        await updateItemFromHook({ category: "tasks", data: {}, models: makeModels(), filter: { _id: ITEM } }, TENANT);
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
    });
});

describe("runConfigActions updateItem filter", () => {
    it("passes the full resolved filter and modelKey for a non-_id filter", async () => {
        const cb = vi.fn().mockResolvedValue({});
        await runConfigActions({
            config: [{ type: "updateItem", category: "weddings", modelKey: "weddings", filter: { scopeId: "_id", status: "active" } }],
            values: { _id: PROJECT, tenantId: TENANT },
            cb,
            getCb: vi.fn().mockResolvedValue(null),
            models: makeModels(),
        });
        expect(cb).toHaveBeenCalledWith(
            expect.objectContaining({
                isUpdate: true,
                modelKey: "weddings",
                filter: { scopeId: PROJECT, status: "active" },
            }),
        );
    });

    it("throws instead of writing when the filter's id reference is missing", async () => {
        const cb = vi.fn().mockResolvedValue({});
        await expect(
            runConfigActions({
                config: [{ type: "updateItem", category: "projects", filter: { _id: "scopeId" } }],
                values: { _id: ITEM, tenantId: TENANT },
                cb,
                getCb: vi.fn().mockResolvedValue(null),
                models: makeModels(),
            }),
        ).rejects.toThrow(/unresolved filter/);
        expect(cb).not.toHaveBeenCalled();
    });
});
