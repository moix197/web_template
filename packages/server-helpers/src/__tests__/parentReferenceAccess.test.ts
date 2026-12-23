import { describe, it, expect, vi } from "vitest";

vi.mock("@moix197/helpers/src/roleHelpers", () => ({
    roleHasGlobalVisibilityForCategory: (role: string) => role === "owner",
}));
import {
    collectParentReferences,
    assertParentReferencesReadable,
} from "../parentReferenceAccess";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const MEMBER = "64b7f0c2a1b2c3d4e5f60720";
const PROJECT = "64b7f0c2a1b2c3d4e5f60730";
const TASK = "64b7f0c2a1b2c3d4e5f60731";

// Mirrors weddings: scope/scopeId to projects + afterUpdate updateItem { _id: "scopeId" } on projects.
const weddingsCfg = {
    data: { name: "weddings", model: "weddings", scope: "all" },
    forms: {
        update: {
            afterUpdate: [
                { type: "updateItem", category: "projects", filter: { _id: "scopeId" } },
                { type: "updateItem", category: "weddings", filter: { _id: "_id" } },
            ],
        },
    },
};
const projectsCfg = { data: { name: "projects", model: "projects" } }; // user-scoped by default
const tasksCfg = { data: { name: "tasks", model: "tasks", scope: "all" } };
const shootCfg = {
    data: { name: "shoot_sessions", model: "shoot_sessions" },
    forms: { update: { afterUpdate: [{ type: "updateItem", category: "tasks", filter: { _id: "linkedTaskId" } }] } },
};
const configs = { weddings: weddingsCfg, projects: projectsCfg, tasks: tasksCfg, shoot_sessions: shootCfg };

function makeUserTenant(role = "member") {
    return { _id: MEMBER, role, tenantId: { _id: TENANT, industry: "videography" } };
}

function makeCtx(rows: unknown[] = [{ _id: PROJECT }], role = "member") {
    const getDataFromDb = vi.fn().mockResolvedValue(rows);
    return {
        getDataFromDb,
        ctx: { configs, userTenant: makeUserTenant(role), userToken: { role: "user" }, models: {}, getDataFromDb },
    };
}

describe("collectParentReferences", () => {
    it("finds scopeId and hook target ids, deduped, skipping self `_id` targets", () => {
        const refs = collectParentReferences({
            cfgForCat: weddingsCfg,
            values: { scope: "projects", scopeId: PROJECT, tenantId: TENANT },
            configs,
        });
        expect(refs).toEqual([{ field: "scopeId", category: "projects", id: PROJECT }]);
    });

    it("ignores scope values that are not config keys and fields not being written", () => {
        expect(
            collectParentReferences({ cfgForCat: tasksCfg, values: { scope: "nope", scopeId: PROJECT }, configs }),
        ).toEqual([]);
        expect(collectParentReferences({ cfgForCat: weddingsCfg, values: { title: "x" }, configs })).toEqual([]);
    });

    it("uses the current item's scope when an update changes only scopeId", () => {
        expect(
            collectParentReferences({
                cfgForCat: tasksCfg,
                values: { scopeId: PROJECT },
                currentItem: { scope: "projects" },
                configs,
            }),
        ).toEqual([{ field: "scopeId", category: "projects", id: PROJECT }]);
    });

    it("strict (final values): rejects a scopeId whose scope is omitted or not a config key", () => {
        expect(() =>
            collectParentReferences({ cfgForCat: tasksCfg, values: { scopeId: PROJECT }, configs, strict: true }),
        ).toThrow(/Invalid reference in "scopeId"/);
        expect(() =>
            collectParentReferences({
                cfgForCat: tasksCfg,
                values: { scope: "nope", scopeId: PROJECT },
                configs,
                strict: true,
            }),
        ).toThrow(/Invalid reference in "scopeId"/);
    });

    it("re-checks the stored scopeId when an update changes only scope", () => {
        expect(
            collectParentReferences({
                cfgForCat: tasksCfg,
                values: { scope: "projects" },
                currentItem: { scope: "tasks", scopeId: PROJECT },
                configs,
            }),
        ).toEqual([{ field: "scopeId", category: "projects", id: PROJECT }]);
    });

    it("resolves dotted hook target fields from nested and dot-notation values", () => {
        const cfg = {
            forms: { update: { afterUpdate: [{ type: "updateItem", category: "tasks", filter: { _id: "meta.taskId" } }] } },
        };
        const expected = [{ field: "meta.taskId", category: "tasks", id: TASK }];
        expect(collectParentReferences({ cfgForCat: cfg, values: { meta: { taskId: TASK } }, configs })).toEqual(expected);
        expect(collectParentReferences({ cfgForCat: cfg, values: { "meta.taskId": TASK }, configs })).toEqual(expected);
    });

    it("covers other hook-driving refs (shoot_sessions.linkedTaskId → tasks)", () => {
        expect(collectParentReferences({ cfgForCat: shootCfg, values: { linkedTaskId: TASK }, configs })).toEqual([
            { field: "linkedTaskId", category: "tasks", id: TASK },
        ]);
    });
});

describe("assertParentReferencesReadable", () => {
    it("reads the parent pinned to the membership tenant with the parent's data scope", async () => {
        const { ctx, getDataFromDb } = makeCtx();
        await assertParentReferencesReadable({
            ...ctx,
            cfgForCat: weddingsCfg,
            values: { scope: "projects", scopeId: PROJECT, tenantId: "64b7f0c2a1b2c3d4e5f60799" },
        });
        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "projects",
                modelKey: "projects",
                data: { _id: PROJECT, tenantId: TENANT, userTenantId: MEMBER },
            }),
        );
    });

    it("rejects a parent the caller can't read (another member's project / other tenant)", async () => {
        const { ctx } = makeCtx([]);
        await expect(
            assertParentReferencesReadable({ ...ctx, cfgForCat: weddingsCfg, values: { scope: "projects", scopeId: PROJECT } }),
        ).rejects.toThrow(/Parent item not found/);
    });

    it("rejects a non-ObjectId reference without querying", async () => {
        const { ctx, getDataFromDb } = makeCtx();
        await expect(
            assertParentReferencesReadable({
                ...ctx,
                cfgForCat: weddingsCfg,
                values: { scope: "projects", scopeId: { $ne: null } },
            }),
        ).rejects.toThrow(/Invalid reference/);
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("owner/admin bypasses the parent's user scope but stays pinned to the tenant", async () => {
        const { ctx, getDataFromDb } = makeCtx([{ _id: PROJECT }], "owner");
        await assertParentReferencesReadable({ ...ctx, cfgForCat: weddingsCfg, values: { scope: "projects", scopeId: PROJECT } });
        expect(getDataFromDb.mock.calls[0]![0].data).toEqual({ _id: PROJECT, tenantId: TENANT });
    });

    it.each([
        ["an array", [PROJECT]],
        ["an object with _id and an operator", { _id: PROJECT, $ne: null }],
        ["a populated-doc shape", { _id: PROJECT }],
    ])("rejects a reference that is %s instead of normalising it, without querying", async (_label, scopeId) => {
        const { ctx, getDataFromDb } = makeCtx();
        await expect(
            assertParentReferencesReadable({ ...ctx, cfgForCat: weddingsCfg, values: { scope: "projects", scopeId } }),
        ).rejects.toThrow(/Invalid reference/);
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects a non-plain hook-target id even when another field holds the same id as a string", async () => {
        const cfg = {
            data: { name: "x", model: "x" },
            afterNew: [
                { type: "updateItem", category: "projects", filter: { _id: "projectId" } },
                { type: "updateItem", category: "projects", itemId: "otherProjectId" },
            ],
        };
        const { ctx } = makeCtx();
        await expect(
            assertParentReferencesReadable({ ...ctx, cfgForCat: cfg, values: { projectId: PROJECT, otherProjectId: [PROJECT] } }),
        ).rejects.toThrow(/Invalid reference in "otherProjectId"/);
    });

    it("accepts a BSON ObjectId reference", async () => {
        const { Types } = await import("mongoose");
        const { ctx, getDataFromDb } = makeCtx();
        await assertParentReferencesReadable({
            ...ctx,
            cfgForCat: weddingsCfg,
            values: { scope: "projects", scopeId: new Types.ObjectId(PROJECT) },
        });
        expect(getDataFromDb.mock.calls[0]![0].data).toEqual(expect.objectContaining({ _id: PROJECT }));
    });

    it("rejects an unknown client scope when scopeId is a hook target", () => {
        expect(() =>
            collectParentReferences({ cfgForCat: weddingsCfg, values: { scope: "nope", scopeId: PROJECT }, configs }),
        ).toThrow(/Invalid reference in "scope"/);
    });

    it("does nothing when no reference is written", async () => {
        const { ctx, getDataFromDb } = makeCtx();
        await assertParentReferencesReadable({ ...ctx, cfgForCat: weddingsCfg, values: { title: "x" } });
        expect(getDataFromDb).not.toHaveBeenCalled();
    });
});
