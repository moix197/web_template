import { describe, it, expect, vi, beforeEach } from "vitest";

// The app's own industries, without the example app of core's tests
vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");

// Regression: wedding_videography_tasks' create form sends scopeId but no scope;
// its beforeNew addValue sets scope: "projects" and copies the project's title /
// dataId / dataModel via fromDbValues. The parent check must run on those final
// values, and the fromDbValues lookup must be pinned to the caller's tenant.
// Runs the real resolveContext + runCreateLifecycle and hook engine with the
// real config; only the DB functions (and model schemas) are faked.

const TENANT = "64b000000000000000000001";
const OTHER_TENANT = "64b000000000000000000002";
const ME = "64b0000000000000000000aa";
const PROJECT_OTHER_TENANT = "64b0000000000000000000b1";
const PROJECT_HIDDEN = "64b0000000000000000000b2";
const PROJECT_VISIBLE = "64b0000000000000000000b3";

type Doc = Record<string, unknown>;

const db = vi.hoisted(() => {
    const store: Record<string, Doc[]> = {};
    const hidden = new Set<string>();
    const matches = (doc: Doc, filter: Doc) =>
        Object.entries(filter).every(([k, v]) => String(doc[k]) === String(v));
    const find = (category: string, filter: Doc) =>
        (store[category] ?? []).filter((d) => matches(d, filter));
    return {
        store,
        hidden,
        checkIfItemExistsOnDb: vi.fn(async ({ category, data, skipNotFound }: { category: string; data: Doc; skipNotFound?: boolean }) => {
            const doc = find(category, data)[0] ?? null;
            if (!doc && !skipNotFound) throw new Error("The item doesn't exists, please contact a system admin");
            return doc;
        }),
        // getData read: the visibility layer hides `hidden` ids from the caller.
        getDataFromDb: vi.fn(async ({ category, data }: { category: string; data: Doc }) =>
            find(category, data).filter((d) => !hidden.has(String(d._id)))),
        addItemsWithTransaction: vi.fn(async () => {
            throw new Error("REACHED_WRITE");
        }),
        addItemToDb: vi.fn(async () => {
            throw new Error("REACHED_WRITE");
        }),
    };
});

vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    checkIfItemExistsOnDb: db.checkIfItemExistsOnDb,
    getDataFromDb: db.getDataFromDb,
    addItemsWithTransaction: db.addItemsWithTransaction,
    addItemToDb: db.addItemToDb,
}));
vi.mock("@moix197/helpers/src/roleHelpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/helpers/src/roleHelpers")>()),
    roleHasGlobalVisibilityForCategory: () => false,
}));

import { resolveContext, runCreateLifecycle, type CreateLifecycleDeps } from "@moix197/server-helpers";
import { getConfigByCategory } from "@/data/config/configs";
import { makeFakeAppModel } from "../../../../../packages/server-helpers/src/__tests__/testFakes";
import type { RelationshipDocument } from "@moix197/helpers";

// Real models need the full app module graph; the lifecycle only asks them whether they have a tenantId path.
const tenantIdSchema = { path: (p: string) => (p === "tenantId" ? {} : undefined) };
const tenantScopedModel = Object.assign(makeFakeAppModel(), { schema: tenantIdSchema });
const basicModels = {
    projects: tenantScopedModel,
    tasks: tenantScopedModel,
    relationships: Object.assign(makeFakeAppModel<RelationshipDocument>(), { schema: tenantIdSchema }),
};

const session = {
    startTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    abortTransaction: vi.fn(),
    endSession: vi.fn(),
};

const deps: CreateLifecycleDeps = {
    getConfigByCategory,
    basicModels,
    connectToDatabase: async () => ({ client: { startSession: () => session } }) as never,
    validateValues: ({ values, validFields }) =>
        Object.fromEntries(Object.entries(values).filter(([k]) => validFields.some((f: { name: string }) => f.name === k))),
    allowedFieldsForAction: () => new Set(["scopeId", "title"]),
};

const userTenant = { _id: ME, role: "member", tenantId: { _id: TENANT, industry: "weddings" } };
const userToken = { id: "64b0000000000000000000cc", role: "user" };

async function createTask(scopeId: string) {
    const body = { category: "tasks", data: { scopeId, title: "Edit teaser" }, activeTenant: { _id: TENANT } };
    const ctx = await resolveContext(body, userToken, userTenant, deps);
    return runCreateLifecycle({
        body,
        userToken,
        userTenant,
        cfgForCat: ctx.cfgForCat,
        validatedValues: ctx.validatedValues,
        tenantId: ctx.tenantId,
        broadcastCallback: vi.fn(),
        deps,
    });
}

function project(_id: string, tenantId: string): Doc {
    return { _id, tenantId, title: `Project ${_id}`, dataId: "64b0000000000000000000d1", dataModel: "weddings" };
}

beforeEach(() => {
    vi.clearAllMocks();
    db.store.projects = [
        project(PROJECT_OTHER_TENANT, OTHER_TENANT),
        project(PROJECT_HIDDEN, TENANT),
        project(PROJECT_VISIBLE, TENANT),
    ];
    db.hidden.clear();
    db.hidden.add(PROJECT_HIDDEN);
});

describe("wedding_videography_tasks create: parent reference on final values", () => {
    it("rejects a task under another tenant's project and never reads it", async () => {
        await expect(createTask(PROJECT_OTHER_TENANT)).rejects.toThrow();

        expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
        for (const call of db.checkIfItemExistsOnDb.mock.calls) {
            if (call[0].category === "projects") expect(call[0].data).toMatchObject({ tenantId: TENANT });
        }
        const projectReads = await Promise.all(
            db.checkIfItemExistsOnDb.mock.results.map((r) => r.value as Promise<unknown>).map((p) => p.catch(() => null)),
        );
        expect(projectReads).not.toContainEqual(expect.objectContaining({ _id: PROJECT_OTHER_TENANT }));
    });

    it("rejects a task under a same-tenant project the caller cannot see", async () => {
        await expect(createTask(PROJECT_HIDDEN)).rejects.toThrow(/Parent item not found for "scopeId"/);

        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "projects",
                data: expect.objectContaining({ _id: PROJECT_HIDDEN, tenantId: TENANT }),
                visibilityConfig: expect.anything(),
            }),
        );
        expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
        expect(db.addItemToDb).not.toHaveBeenCalled();
    });

    it("lets a visible same-tenant project through to the write", async () => {
        await expect(createTask(PROJECT_VISIBLE)).rejects.toThrow("REACHED_WRITE");
    });
});
