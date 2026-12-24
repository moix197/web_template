import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AuthenticatedUserTenant, VerifiedSessionUser } from "@moix197/auth/src/types";
import type { TransactionInputOperation } from "@moix197/db/server";
import { isRecord } from "@moix197/helpers/src/configHelpers/readFormFields";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import type { UpdateRequestBody } from "../app/api/update/updateItem";
import type { RunConfigActionsOptions } from "@moix197/server-helpers";

// Regression tests for /api/update, /api/bulkUpdate and /api/delete:
// - writes AND the category data scope into the item filter (M4)
// - bulkUpdate runs the same per-item path as /update (M1)

const TENANT = "64b000000000000000000001";
const ME = "64b0000000000000000000aa";
const ITEM_A = "64b0000000000000000000a1";
const ITEM_B = "64b0000000000000000000a2";

/** The request context fields the routes read. */
interface TestRequestContext {
    body: Record<string, unknown>;
    userToken: VerifiedSessionUser;
    userTenant: AuthenticatedUserTenant;
}

const m = vi.hoisted(() => ({
    ctx: undefined as TestRequestContext | undefined,
    configs: {} as Record<string, unknown>,
    checkIfItemExistsOnDb: vi.fn(),
    getDataFromDb: vi.fn(async (): Promise<unknown[]> => []),
    updateItemFromDb: vi.fn<(args: { data: Record<string, unknown> }) => Promise<object>>(async () => ({})),
    addItemToDb: vi.fn(),
    addItemsWithTransaction: vi.fn<(args: { operations: TransactionInputOperation[] }) => Promise<unknown[]>>(
        async () => [],
    ),
    checkUpdatePermission: vi.fn(async () => true),
    buildReadVisibilityFilter: vi.fn(async (): Promise<Record<string, unknown> | null> => null),
    allowedFieldsForAction: vi.fn(() => new Set(["read", "title"])),
    requireDeletePermission: vi.fn(),
    runConfigActions: vi.fn(async ({ values }: RunConfigActionsOptions) => ({
        resultValues: values,
        sideEffects: [] as Array<{ type: string }>,
    })),
    runAccessMirroringHook: vi.fn(async () => undefined),
    runAfterDeleteHooks: vi.fn(async () => undefined),
    executeSideEffects: vi.fn(async () => undefined),
    session: {
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        abortTransaction: vi.fn(),
        endSession: vi.fn(),
    },
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: Record<string, () => unknown>) => handlers.POST,
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => m.ctx,
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/config/configs", () => ({ getConfigByCategory: () => m.configs }));
vi.mock("@moix197/db/server", () => ({
    checkIfItemExistsOnDb: m.checkIfItemExistsOnDb,
    getDataFromDb: m.getDataFromDb,
    updateItemFromDb: m.updateItemFromDb,
    addItemToDb: m.addItemToDb,
    addItemsWithTransaction: m.addItemsWithTransaction,
    connectToDatabase: async () => ({ client: { startSession: () => m.session } }),
    buildReadVisibilityFilter: m.buildReadVisibilityFilter,
    isTenantScopedModel: () => true,
}));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({
    checkUpdatePermission: m.checkUpdatePermission,
}));
vi.mock("@moix197/web_auth/src/server/guard", () => ({
    allowedFieldsForAction: m.allowedFieldsForAction,
    requireDeletePermission: m.requireDeletePermission,
}));
vi.mock("@moix197/validation", () => ({
    validateValuesFromDataModelAndReturnOnlyValidOnes: ({
        values,
        validFields,
    }: {
        values: object;
        validFields: readonly { name: string }[];
    }) =>
        Object.fromEntries(
            Object.entries(values).filter(([k]) => validFields.some((f) => f.name === k)),
        ),
}));
vi.mock("@moix197/helpers/src/roleHelpers", () => ({
    roleHasGlobalVisibilityForCategory: (role: string) => role === "owner",
}));
vi.mock("@moix197/helpers", async (importOriginal) => ({
    // The original module first: the write guard loads the industry registry (configs).
    ...(await importOriginal<typeof import("@moix197/helpers")>()),
    ...(await import("@moix197/helpers/src/objectId")),
    ...(await import("@moix197/helpers/src/tenantGuard")),
    ...(await import("@moix197/helpers/src/dataScopeHelpers")),
    checkIfMongooseObjAndReturnIt: (await import("@moix197/helpers/src/utils")).checkIfMongooseObjAndReturnIt,
    broadcastRealtimeEvent: vi.fn(),
    getByPath: vi.fn(),
    resolveTenantTimezone: () => "UTC",
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/helpers/server", () => ({
    runConfigActions: m.runConfigActions,
    executeSideEffects: m.executeSideEffects,
    runFieldListHooks: vi.fn(),
}));
vi.mock("@moix197/helpers/src/accessMirroringHooks", () => ({
    runAccessMirroringHook: m.runAccessMirroringHook,
}));
vi.mock("@moix197/observability/server", () => ({
    trackDuration: (_name: string, fn: () => unknown) => fn(),
}));
vi.mock("@moix197/server-helpers", async () => ({
    ...(await import("@moix197/server-helpers/src/routeHelpers")),
    ...(await import("@moix197/server-helpers/src/lifecycleGuards")),
    ...(await import("@moix197/server-helpers/src/postCommit")),
    ...(await import("@moix197/server-helpers/src/parentReferenceAccess")),
    ...(await import("@moix197/server-helpers/src/tenantPinnedRead")),
    broadcastItemEvent: vi.fn(),
    runAfterDeleteHooks: m.runAfterDeleteHooks,
}));

import { POST as updatePost } from "../app/api/update/route";
import { POST as bulkUpdatePost } from "../app/api/bulkUpdate/route";
import { POST as deletePost } from "../app/api/delete/route";
import { broadcastItemEvent } from "@moix197/server-helpers";

const run = (handler: unknown) => (handler as () => Promise<unknown>)();

function makeUserTenant(overrides: Partial<AuthenticatedUserTenant> = {}): AuthenticatedUserTenant {
    return {
        _id: ME,
        userId: "64b0000000000000000000ff",
        role: "user",
        tenantId: { _id: TENANT, industry: "workshop", status: "active" },
        ...overrides,
    };
}

function currentCtx(): TestRequestContext {
    if (!m.ctx) throw new Error("setRequest was not called");
    return m.ctx;
}

/** The current request body as /api/update reads it. */
function currentUpdateBody(): UpdateRequestBody {
    const { body } = currentCtx();
    const { category, id, data } = body;
    if (typeof category !== "string" || typeof id !== "string" || !isRecord(data)) {
        throw new Error("not an update request body");
    }
    return { ...body, category, id, data };
}

/** updateItemForCaller with the current request, as /api/update calls it. */
async function updateAsCaller() {
    const { updateItemForCaller } = await import("../app/api/update/updateItem");
    const ctx = currentCtx();
    return updateItemForCaller(currentUpdateBody(), ctx.userToken, ctx.userTenant);
}

function makeCategoryConfig(overrides: Record<string, unknown> = {}) {
    return {
        data: { model: "notifications", scope: "userOnly", scopeField: "recipientId" },
        forms: { update: { values: [{ name: "read" }, { name: "title" }] } },
        ...overrides,
    };
}

function setRequest(body: Record<string, unknown>, userTenant = makeUserTenant()) {
    m.ctx = { body: { activeTenant: { _id: TENANT }, ...body }, userToken: { id: "u1", role: null }, userTenant };
}

beforeEach(() => {
    vi.clearAllMocks();
    m.configs = { notifications: makeCategoryConfig() };
    m.checkIfItemExistsOnDb.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...data }));
    m.checkUpdatePermission.mockResolvedValue(true);
    m.runConfigActions.mockImplementation(async ({ values }) => ({ resultValues: values, sideEffects: [] }));
    vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("/api/update data scope", () => {
    it("ANDs the scope field into the item filter of every read and write", async () => {
        setRequest({ category: "notifications", id: ITEM_A, data: { read: true } });

        await run(updatePost);

        const scoped = { _id: ITEM_A, tenantId: TENANT, recipientId: ME };
        expect(m.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: scoped }),
        );
        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ filterValues: scoped, data: expect.objectContaining({ read: true }) }),
        );
    });

    it("rejects another member's item without writing", async () => {
        m.checkIfItemExistsOnDb.mockResolvedValue(null);
        setRequest({ category: "notifications", id: ITEM_A, data: { read: true } });

        await expect(run(updatePost)).rejects.toThrow("errors.itemNotFound");
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
        expect(m.runConfigActions).not.toHaveBeenCalled();
    });

    it("fails closed when the membership has no _id", async () => {
        setRequest(
            { category: "notifications", id: ITEM_A, data: { read: true } },
            makeUserTenant({ _id: undefined }),
        );

        await expect(run(updatePost)).rejects.toThrow("A workspace membership is required");
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });
});

describe("/api/update post-commit side effects", () => {
    // Regression: a side-effect failure after commit used to hit abortTransaction and turn the committed update into a 500.
    it("answers success and does not abort when a post-commit side effect throws", async () => {
        m.runConfigActions.mockImplementation(async ({ values }) => ({
            resultValues: values,
            sideEffects: [{ type: "sendEmail" }],
        }));
        m.executeSideEffects.mockRejectedValueOnce(new Error("mailer down"));
        m.configs = { notifications: makeCategoryConfig({ forms: { update: { values: [{ name: "read" }], afterUpdate: [{ type: "sendEmail" }] } } }) };
        setRequest({ category: "notifications", id: ITEM_A, data: { read: true } });

        await expect(run(updatePost)).resolves.toEqual({ message: "success.itemUpdated" });
        expect(m.executeSideEffects).toHaveBeenCalledTimes(1);
        expect(m.session.commitTransaction).toHaveBeenCalledTimes(1);
        expect(m.session.abortTransaction).not.toHaveBeenCalled();
    });
});

describe("/api/update reload after commit", () => {
    // Regression: a failed reload returned undefined silently and skipped
    // access mirroring without a log line.
    it("logs (ids only) and answers with the id + written values when the reload fails", async () => {
        const stored = { _id: ITEM_A, tenantId: TENANT, recipientId: ME, title: "secret title" };
        m.checkIfItemExistsOnDb
            .mockResolvedValueOnce(stored) // findItemOrThrow
            .mockResolvedValueOnce(stored) // oldDoc
            .mockRejectedValueOnce(new Error("db blip")); // post-commit reload
        setRequest({ category: "notifications", id: ITEM_A, data: { read: true } });

        const result = await updateAsCaller();

        expect(result).toEqual(expect.objectContaining({ read: true, _id: ITEM_A }));
        expect(result).not.toHaveProperty("title");
        expect(m.session.commitTransaction).toHaveBeenCalledTimes(1);
        expect(m.session.abortTransaction).not.toHaveBeenCalled();
        expect(m.runAccessMirroringHook).not.toHaveBeenCalled();
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining("reload after commit failed"),
            { category: "notifications", itemId: ITEM_A, tenantId: TENANT },
        );
        expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret title");
    });

    it("mirrors access with the reloaded document when the reload works", async () => {
        setRequest({ category: "notifications", id: ITEM_A, data: { read: true } });

        const result = await updateAsCaller();

        expect(result).toEqual({ _id: ITEM_A, tenantId: TENANT, recipientId: ME });
        expect(m.runAccessMirroringHook).toHaveBeenCalledTimes(1);
    });
});

describe("/api/update hook triggerFields gate", () => {
    const beforeUpdate = [{ type: "notify", triggerFields: ["status"] }];

    it("passes only the keys that survived validation and field permissions as changedFields", async () => {
        m.configs = {
            notifications: makeCategoryConfig({
                forms: { update: { values: [{ name: "title" }, { name: "status" }], beforeUpdate } },
            }),
        };
        // status is a form field but the caller's role may not write it; junk is no field at all.
        m.allowedFieldsForAction.mockReturnValueOnce(new Set(["title"]));
        setRequest({ category: "notifications", id: ITEM_A, data: { title: "x", status: "accepted", junk: 1 } });

        await updateAsCaller();

        expect(m.runConfigActions).toHaveBeenCalledWith(
            expect.objectContaining({ config: beforeUpdate, changedFields: ["title"] }),
        );
    });

    it("keeps a permitted, validated trigger key", async () => {
        m.configs = {
            notifications: makeCategoryConfig({
                forms: { update: { values: [{ name: "status" }], beforeUpdate } },
            }),
        };
        m.allowedFieldsForAction.mockReturnValueOnce(new Set(["status"]));
        setRequest({ category: "notifications", id: ITEM_A, data: { status: "accepted" } });

        await updateAsCaller();

        expect(m.runConfigActions).toHaveBeenCalledWith(
            expect.objectContaining({ config: beforeUpdate, changedFields: ["status"] }),
        );
    });
});

describe("/api/update moving an item out of the caller's scope", () => {
    const OTHER = "64b0000000000000000000bb";

    // In-memory item: reads match by every filter key, like the scoped Mongo query.
    function seedStoredItem() {
        const stored: Record<string, unknown> = { _id: ITEM_A, tenantId: TENANT, recipientId: ME, title: "private" };
        const matches = (data: Record<string, unknown>) =>
            Object.entries(data).every(([k, v]) => String(stored[k]) === String(v));
        type ReadArgs = { data: Record<string, unknown>; skipNotFound?: boolean };
        m.checkIfItemExistsOnDb.mockImplementation(async ({ data, skipNotFound }: ReadArgs) => {
            if (matches(data)) return { ...stored };
            if (skipNotFound) return null;
            throw new Error("The item doesn't exists, please contact a system admin");
        });
        m.updateItemFromDb.mockImplementationOnce(async (...args: unknown[]) => {
            Object.assign(stored, (args[0] as { data: Record<string, unknown> }).data);
            return {};
        });
        m.allowedFieldsForAction.mockReturnValueOnce(new Set(["recipientId"]));
    }

    // Regression: the post-commit reload used the caller's scoped filter, found
    // nothing once the item was reassigned, logged "reload after commit failed"
    // and skipped access mirroring (with afterUpdate it aborted the update).
    it.each([
        ["without afterUpdate", undefined],
        ["with afterUpdate", [{ type: "notify" }]],
    ])("runs access mirroring with the server-side document %s and returns only the written values", async (_label, afterUpdate) => {
        vi.spyOn(console, "info").mockImplementation(() => {});
        m.configs = {
            notifications: makeCategoryConfig({ forms: { update: { values: [{ name: "recipientId" }], afterUpdate } } }),
        };
        seedStoredItem();
        setRequest({ category: "notifications", id: ITEM_A, data: { recipientId: OTHER } });

        const result = await updateAsCaller();

        expect(result).toEqual({ _id: ITEM_A, tenantId: TENANT, recipientId: OTHER });
        expect(result).not.toHaveProperty("title");
        expect(m.runAccessMirroringHook).toHaveBeenCalledWith(
            "update",
            expect.objectContaining({ _id: ITEM_A, recipientId: OTHER, title: "private" }),
            "notifications",
            expect.anything(),
            expect.anything(),
            ["recipientId"],
            expect.objectContaining({ recipientId: ME }),
            expect.anything(),
        );
        expect(m.session.abortTransaction).not.toHaveBeenCalled();
        expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining("reload after commit failed"), expect.anything());
        expect(console.info).toHaveBeenCalledWith(
            expect.stringContaining("no longer visible to caller"),
            { category: "notifications", itemId: ITEM_A, tenantId: TENANT },
        );
    });

    it("runs afterUpdate hooks with the reassigned document", async () => {
        vi.spyOn(console, "info").mockImplementation(() => {});
        const afterUpdate = [{ type: "notify" }];
        m.configs = {
            notifications: makeCategoryConfig({ forms: { update: { values: [{ name: "recipientId" }], afterUpdate } } }),
        };
        seedStoredItem();
        setRequest({ category: "notifications", id: ITEM_A, data: { recipientId: OTHER } });

        await updateAsCaller();

        expect(m.runConfigActions).toHaveBeenCalledWith(
            expect.objectContaining({ config: afterUpdate, values: expect.objectContaining({ recipientId: OTHER }) }),
        );
    });
});

describe("/api/update parent references", () => {
    const PROJECT = "64b0000000000000000000c1";

    beforeEach(() => {
        // A child item: scopeId → projects, and an afterUpdate hook that writes projects by scopeId.
        m.configs = {
            appointments: makeCategoryConfig({
                data: { model: "appointments", scope: "all" },
                forms: {
                    update: {
                        values: [{ name: "title" }, { name: "scopeId" }],
                        afterUpdate: [{ type: "updateItem", category: "projects", filter: { _id: "scopeId" } }],
                    },
                },
            }),
            projects: { data: { model: "projects" } },
        };
        m.allowedFieldsForAction.mockReturnValue(new Set(["title", "scopeId"]));
    });

    it("rejects pointing an item at a project the caller can't read, without writing", async () => {
        m.getDataFromDb.mockResolvedValue([]);
        setRequest({ category: "appointments", id: ITEM_A, data: { scopeId: PROJECT } });

        await expect(run(updatePost)).rejects.toThrow(/Parent item not found/);
        expect(m.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "projects",
                data: { _id: PROJECT, tenantId: TENANT, userTenantId: ME },
            }),
        );
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
        expect(m.runConfigActions).not.toHaveBeenCalled();
    });

    it("allows a readable project", async () => {
        m.getDataFromDb.mockResolvedValue([{ _id: PROJECT }]);
        setRequest({ category: "appointments", id: ITEM_A, data: { scopeId: PROJECT } });

        await run(updatePost);
        expect(m.updateItemFromDb).toHaveBeenCalled();
    });
});

describe("/api/update default (user-scoped) category", () => {
    const OTHER_MEMBER = "64b0000000000000000000bb";

    // Fake DB: the item belongs to another member of the same tenant.
    function storeItemOwnedBy(owner: string) {
        m.checkIfItemExistsOnDb.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
            const item: Record<string, unknown> = { _id: ITEM_A, tenantId: TENANT, userTenantId: owner };
            return Object.entries(data).every(([k, v]) => item[k] === v) ? item : null;
        });
    }

    beforeEach(() => {
        // No data.scope: secure-by-default user scoping on userTenantId.
        m.configs = { leads: makeCategoryConfig({ data: { model: "leads" } }) };
    });

    it("returns not found for another member's item to a non-global role, without writing", async () => {
        storeItemOwnedBy(OTHER_MEMBER);
        setRequest({ category: "leads", id: ITEM_A, data: { title: "x" } });

        await expect(run(updatePost)).rejects.toThrow("errors.itemNotFound");
        expect(m.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: ITEM_A, tenantId: TENANT, userTenantId: ME } }),
        );
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("lets a global-visibility role update another member's item", async () => {
        storeItemOwnedBy(OTHER_MEMBER);
        setRequest({ category: "leads", id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "owner" }));

        await run(updatePost);

        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ filterValues: { _id: ITEM_A, tenantId: TENANT } }),
        );
    });
});

describe("/api/update on userTenants reaches the membership guard", () => {
    beforeEach(async () => {
        const { setAuthConfig } = await import("@moix197/auth/config");
        setAuthConfig({
            checkIfItemExistsOnDb: null,
            basicModels: null,
            basicConfigs: null,
            industryRoleRegistry: {
                workshop: {
                    owner: { key: "owner", rank: 100, permissions: [] },
                    admin: { key: "admin", rank: 80, permissions: [] },
                },
            },
            secret: "",
        });
        // Real hook engine for beforeUpdate, so the configured guard actually runs.
        const actual = await vi.importActual<typeof import("@moix197/server-helpers/addValuesFromConfig")>(
            "@moix197/server-helpers/addValuesFromConfig",
        );
        m.runConfigActions.mockImplementation(actual.runConfigActions);
        m.configs = {
            userTenants: makeCategoryConfig({
                data: { model: "userTenants", scope: "all" },
                forms: {
                    update: {
                        values: [{ name: "role" }],
                        beforeUpdate: [{ type: "validateMembershipChange", operation: "update" }],
                    },
                },
            }),
        };
        m.allowedFieldsForAction.mockReturnValue(new Set(["role"]));
    });

    afterEach(() => {
        m.runConfigActions.mockImplementation(async ({ values }: { values: Record<string, unknown> }) => ({
            resultValues: values,
            sideEffects: [],
        }));
        m.allowedFieldsForAction.mockReturnValue(new Set(["read", "title"]));
    });

    it("rejects self promotion without writing", async () => {
        const me = makeUserTenant({ role: "admin" });
        m.checkIfItemExistsOnDb.mockResolvedValue({ _id: ME, tenantId: TENANT, role: "admin", status: "active" });
        setRequest({ category: "userTenants", id: ME, data: { role: "owner" } }, me);

        await expect(run(updatePost)).rejects.toThrow("your own role or status");
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
        expect(m.session.abortTransaction).toHaveBeenCalled();
    });
});

describe("/api/delete preventDelete", () => {
    // Regression: the invoices config said "No deletion", but only
    // `invoices:delete` was checked, which every owner holds.
    it.each(["user", "owner"])("keeps invoices, also for a system %s who owns the workspace", async (systemRole) => {
        const invoices = (await import("@/data/config/invoices")).default;
        m.configs = { invoices };
        setRequest({ category: "invoices", id: ITEM_A }, makeUserTenant({ role: "owner" }));
        m.ctx!.userToken = { id: "u1", role: systemRole };

        await expect(run(deletePost)).rejects.toThrow("errors.deleteNotAllowed");
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(m.addItemsWithTransaction).not.toHaveBeenCalled();
    });
});

describe("/api/update write-once records", () => {
    it.each(["userActivity", "queueJobHistory"])("refuses %s with a clear 403, single and bulk path alike", async (category) => {
        m.configs = { [category]: makeCategoryConfig({ data: { model: category, scope: "all" } }) };
        setRequest({ category, id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "owner" }));

        await expect(run(updatePost)).rejects.toMatchObject({
            statusCode: 403,
            translationKey: "errors.recordChangeNotAllowed",
        });
        await expect(updateAsCaller()).rejects.toMatchObject({ statusCode: 403 });
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });
});

describe("/api/delete records to keep", () => {
    const CATEGORIES = ["transactions", "userActivity", "queueJobHistory", "invoices"];

    it.each(CATEGORIES)("refuses %s for a system owner, also when its config forgets preventDelete", async (category) => {
        m.configs = { [category]: makeCategoryConfig({ data: { model: category, scope: "all" } }) };
        setRequest({ category, id: ITEM_A }, makeUserTenant({ role: "owner" }));
        m.ctx!.userToken = { id: "u1", role: "owner" };

        await expect(run(deletePost)).rejects.toMatchObject({ statusCode: 403, translationKey: "errors.deleteNotAllowed" });
        expect(m.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    // An industry without the payments feature has no `transactions` config at all.
    it.each(CATEGORIES)("answers for %s as for any unknown category when the industry lacks its config", async (category) => {
        m.configs = {};
        setRequest({ category, id: ITEM_A }, makeUserTenant({ role: "owner" }));
        m.ctx!.userToken = { id: "u1", role: "owner" };

        await expect(run(deletePost)).rejects.toMatchObject({ params: { key: "errors.categoryNotFound", statusCode: 404 } });
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(m.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it.each([
        { category: "transactions" },
        { category: "tasks", modelKey: "userActivity" },
    ])("refuses a cascade delete into %o without deleting the parent", async (target) => {
        m.configs = {
            notifications: makeCategoryConfig({
                afterDelete: [{ type: "deleteItem", ...target, filter: { invoiceId: "_id" } }],
            }),
        };
        setRequest({ category: "notifications", id: ITEM_A });

        await expect(run(deletePost)).rejects.toMatchObject({ statusCode: 403 });
        expect(m.addItemsWithTransaction).not.toHaveBeenCalled();
    });
});

describe("/api/delete data scope", () => {
    it("deletes with the scoped filter", async () => {
        setRequest({ category: "notifications", id: ITEM_A });

        await run(deletePost);

        const [{ operations }] = m.addItemsWithTransaction.mock.calls[0]!;
        expect(readProperty(operations[0], "filter")).toEqual({ _id: ITEM_A, tenantId: TENANT, recipientId: ME });
    });

    // Post-commit afterDelete hooks (e.g. disconnectRealtimeUser on userTenants) run only after commit.
    it("runs post-commit afterDelete hooks with the deleted item after commit", async () => {
        setRequest({ category: "notifications", id: ITEM_A });

        await run(deletePost);

        expect(m.runAfterDeleteHooks).toHaveBeenCalledWith(
            expect.objectContaining({ item: expect.objectContaining({ _id: ITEM_A }) }),
        );
        expect(m.session.commitTransaction.mock.invocationCallOrder[0]).toBeLessThan(
            m.runAfterDeleteHooks.mock.invocationCallOrder[0]!,
        );
    });

    it("does not run post-commit afterDelete hooks when the delete fails", async () => {
        m.addItemsWithTransaction.mockRejectedValueOnce(new Error("write failed"));
        setRequest({ category: "notifications", id: ITEM_A });

        await expect(run(deletePost)).rejects.toThrow("write failed");
        expect(m.runAfterDeleteHooks).not.toHaveBeenCalled();
    });

    it("rejects another member's item without deleting", async () => {
        m.checkIfItemExistsOnDb.mockResolvedValue(null);
        setRequest({ category: "notifications", id: ITEM_A });

        await expect(run(deletePost)).rejects.toThrow("errors.itemNotFound");
        expect(m.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: ITEM_A, tenantId: TENANT, recipientId: ME } }),
        );
        expect(m.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("rejects a paused (read-only) tenant with the frozen error without deleting", async () => {
        setRequest(
            { category: "notifications", id: ITEM_A },
            makeUserTenant({ tenantId: { _id: TENANT, industry: "workshop", status: "paused" } }),
        );

        await expect(run(deletePost)).rejects.toThrow(/currently frozen/);
        expect(m.addItemsWithTransaction).not.toHaveBeenCalled();
    });
});

// Characterization (zod-validation Phase 8): the delete body keeps its id
// coalescing (id || _id || itemId), its id check and its check order.
describe("/api/delete body", () => {
    function deletedFilter() {
        const [{ operations }] = m.addItemsWithTransaction.mock.calls[0]!;
        return readProperty(operations[0], "filter");
    }

    it.each([
        ["operator-object id", { id: { $ne: null } }],
        ["operator-object _id", { _id: { $ne: null } }],
        ["falsy id then operator-object _id", { id: 0, _id: { $ne: null } }],
        ["malformed itemId", { itemId: "zz" }],
        ["no id at all", {}],
        ["numeric id", { id: 5 }],
    ])("characterization: %s -> 400 errors.itemIdRequired, no lookup or delete", async (_label, ids) => {
        setRequest({ category: "notifications", ...ids });

        const err = await run(deletePost).then(
            () => { throw new Error("expected a rejection"); },
            (e: unknown) => e,
        );
        expect(readProperty(err, "params")).toEqual({ key: "errors.itemIdRequired", statusCode: 400 });
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(m.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it.each([
        ["empty id falls back to _id", { id: "", _id: ITEM_A }, ITEM_A],
        ["itemId alone", { itemId: ITEM_A }, ITEM_A],
        ["id wins over _id and itemId", { id: ITEM_A, _id: ITEM_B, itemId: ITEM_B }, ITEM_A],
        ["_id wins over itemId", { _id: ITEM_B, itemId: ITEM_A }, ITEM_B],
    ])("characterization: %s", async (_label, ids, expectedId) => {
        setRequest({ category: "notifications", ...ids });

        await expect(run(deletePost)).resolves.toEqual({ message: "notifications item deleted successfully" });
        expect(deletedFilter()).toEqual({ _id: expectedId, tenantId: TENANT, recipientId: ME });
    });

    it("characterization: a paused tenant gets the frozen error before the id check", async () => {
        setRequest(
            { category: "notifications", id: { $ne: null } },
            makeUserTenant({ tenantId: { _id: TENANT, industry: "workshop", status: "paused" } }),
        );

        await expect(run(deletePost)).rejects.toThrow(/currently frozen/);
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });

    // Unreachable through the route (permissionsFrom "body.category" answers the
    // same 400 first); the handler now mirrors it instead of casting the body.
    it.each([
        ["object category", { category: { $ne: null }, id: ITEM_A }],
        ["blank category", { category: "  ", id: ITEM_A }],
    ])("%s -> 400 errors.invalidCategory, no lookup", async (_label, body) => {
        setRequest(body);

        const err = await run(deletePost).then(
            () => { throw new Error("expected a rejection"); },
            (e: unknown) => e,
        );
        expect(readProperty(err, "params")).toEqual({ key: "errors.invalidCategory", statusCode: 400 });
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });

    it.each([
        ["the body's verified activeTenant", { _id: TENANT }],
        ["the membership tenant for a non-string activeTenant._id", { _id: { $ne: null } }],
    ])("broadcasts the delete to %s", async (_label, activeTenant) => {
        setRequest({ category: "notifications", id: ITEM_A, activeTenant });

        await run(deletePost);

        expect(vi.mocked(broadcastItemEvent)).toHaveBeenCalledWith(
            expect.objectContaining({ event: "category:itemDeleted", tenantId: TENANT }),
        );
    });

    it("characterization: body tenant keys never reach the delete filter", async () => {
        setRequest({ category: "notifications", id: ITEM_A, tenantId: "64b0000000000000000000ee", recipientId: "x" });

        await run(deletePost);

        expect(deletedFilter()).toEqual({ _id: ITEM_A, tenantId: TENANT, recipientId: ME });
    });
});

describe("/api/bulkUpdate uses the /update per-item path", () => {
    it("updates each id with the scoped filter, hooks and access mirroring", async () => {
        setRequest({ category: "notifications", ids: [ITEM_A, ITEM_B], data: { read: true } });

        const res = await run(bulkUpdatePost);

        expect(readProperty(res, "modifiedCount")).toBe(2);
        expect(m.updateItemFromDb).toHaveBeenCalledTimes(2);
        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                filterValues: { _id: ITEM_B, tenantId: TENANT, recipientId: ME },
            }),
        );
        expect(m.runConfigActions).toHaveBeenCalled();
        expect(m.runAccessMirroringHook).toHaveBeenCalledWith(
            "update", expect.anything(), "notifications", expect.anything(),
            expect.anything(), expect.anything(), expect.anything(), expect.anything(),
        );
    });

    it("applies update field permissions like /update", async () => {
        m.allowedFieldsForAction.mockReturnValueOnce(new Set(["read"]));
        setRequest({ category: "notifications", ids: [ITEM_A], data: { read: true, title: "x" } });

        await run(bulkUpdatePost);

        const [{ data }] = m.updateItemFromDb.mock.calls[0]!;
        expect(data).toEqual(expect.objectContaining({ read: true }));
        expect(data).not.toHaveProperty("title");
    });

    it("enforces requireMembershipToUpdate per item without writing", async () => {
        m.configs = {
            tasks: makeCategoryConfig({
                data: { model: "tasks", scope: "all" },
                requireMembershipToUpdate: true,
            }),
        };
        m.checkUpdatePermission.mockResolvedValue(false);
        setRequest({ category: "tasks", ids: [ITEM_A], data: { title: "x" } });

        await expect(run(bulkUpdatePost)).rejects.toThrow("errors.notAssignedToItem");
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("rejects frozen tenants without writing", async () => {
        setRequest(
            { category: "notifications", ids: [ITEM_A], data: { read: true } },
            makeUserTenant({ tenantId: { _id: TENANT, industry: "workshop", status: "paused" } }),
        );

        await expect(run(bulkUpdatePost)).rejects.toThrow(/frozen/);
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("rejects categories with disableBulkUpdate without writing", async () => {
        m.configs = {
            userTenants: makeCategoryConfig({ data: { model: "userTenants", scope: "all" }, disableBulkUpdate: true }),
        };
        setRequest({ category: "userTenants", ids: [ITEM_A], data: { title: "x" } });

        await expect(run(bulkUpdatePost)).rejects.toThrow(/Bulk update is not allowed/);
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("rejects more than 100 ids without writing", async () => {
        const ids = Array.from({ length: 101 }, (_, i) => i.toString(16).padStart(24, "0"));
        setRequest({ category: "notifications", ids, data: { read: true } });

        await expect(run(bulkUpdatePost)).rejects.toThrow("errors.bulkUpdateTooManyIds");
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });
});

describe("writes by id require read visibility", () => {
    const READABLE = { _id: { $in: [ITEM_A] } };
    const NOTHING = { _id: { $in: [] } };
    const projectsCfg = makeCategoryConfig({
        data: { model: "projects", scope: "all" },
        visibility: { rules: { public: { allowedRoles: ["*"] }, private: { allowCreator: true } } },
    });
    const commentsCfg = makeCategoryConfig({ data: { model: "comments", scope: "related" } });

    // Fake DB: a visibility clause `{ _id: { $in } }` hides items not listed.
    function storeVisibleItem() {
        m.checkIfItemExistsOnDb.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
            const clauses = (data.$and ?? []) as Array<{ _id?: { $in: string[] } }>;
            const visible = clauses.every((c) => !c._id || c._id.$in.includes(String(data._id)));
            return visible ? { _id: data._id, tenantId: TENANT, scope: "tasks" } : null;
        });
    }

    beforeEach(() => {
        m.configs = { projects: projectsCfg, comments: commentsCfg };
        storeVisibleItem();
    });

    it("update: a scoped role gets 404 for a project getData hides, without writing", async () => {
        m.buildReadVisibilityFilter.mockResolvedValue(NOTHING);
        setRequest({ category: "projects", id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "technician" }));

        await expect(run(updatePost)).rejects.toThrow("errors.itemNotFound");
        expect(m.buildReadVisibilityFilter).toHaveBeenCalledWith(
            expect.objectContaining({ category: "projects", categoryConfig: projectsCfg }),
        );
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
        expect(m.runConfigActions).not.toHaveBeenCalled();
    });

    it("update: a scoped role with membership writes with the visibility clause in the filter", async () => {
        m.buildReadVisibilityFilter.mockResolvedValue(READABLE);
        setRequest({ category: "projects", id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "technician" }));

        await run(updatePost);

        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ filterValues: { _id: ITEM_A, tenantId: TENANT, $and: [READABLE] } }),
        );
    });

    // Regression: the response read reused the pre-write visibility snapshot, so a
    // caller whose own membership the update removed (access mirroring) still got
    // the full server document, hook-written fields included.
    it("update: answers only id + written values when the write removed the caller's own access", async () => {
        vi.spyOn(console, "info").mockImplementation(() => {});
        m.buildReadVisibilityFilter
            .mockResolvedValueOnce(READABLE) // pre-write check
            .mockResolvedValueOnce(NOTHING); // rebuilt after the write: membership gone
        setRequest({ category: "projects", id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "technician" }));

        const result = await updateAsCaller();

        // Written values only: `scope` exists only on the stored (server) document.
        expect(result).toEqual(expect.objectContaining({ title: "x", _id: ITEM_A }));
        expect(result).not.toHaveProperty("scope");
        expect(m.buildReadVisibilityFilter).toHaveBeenCalledTimes(2);
        expect(m.runAccessMirroringHook.mock.invocationCallOrder[0]).toBeLessThan(
            m.buildReadVisibilityFilter.mock.invocationCallOrder[1]!,
        );
    });

    it("update: returns the document when the caller can still read it after the write", async () => {
        m.buildReadVisibilityFilter.mockResolvedValue(READABLE);
        setRequest({ category: "projects", id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "technician" }));

        const result = await updateAsCaller();

        expect(result).toEqual({ _id: ITEM_A, tenantId: TENANT, scope: "tasks" });
    });

    it("update: fails closed to id + written values when the post-write rebuild throws", async () => {
        m.buildReadVisibilityFilter
            .mockResolvedValueOnce(READABLE)
            .mockRejectedValueOnce(new Error("db down"));
        setRequest({ category: "projects", id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "technician" }));

        const result = await updateAsCaller();
        expect(result).toEqual(expect.objectContaining({ title: "x", _id: ITEM_A }));
        expect(result).not.toHaveProperty("scope");
    });

    it("update: an owner (global visibility) is unchanged: no visibility query, tenant pin only", async () => {
        setRequest({ category: "projects", id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "owner" }));

        await run(updatePost);

        expect(m.buildReadVisibilityFilter).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ filterValues: { _id: ITEM_A, tenantId: TENANT } }),
        );
    });

    it("update: fails closed when the visibility builder throws", async () => {
        m.buildReadVisibilityFilter.mockRejectedValue(new Error("We couldn't get the data, please try again later"));
        setRequest({ category: "projects", id: ITEM_A, data: { title: "x" } }, makeUserTenant({ role: "technician" }));

        await expect(run(updatePost)).rejects.toThrow("We couldn't get the data");
        expect(m.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("delete: 404 for a comment whose parent the caller can't read, without deleting", async () => {
        m.buildReadVisibilityFilter.mockResolvedValue(NOTHING);
        setRequest({ category: "comments", id: ITEM_A }, makeUserTenant({ role: "technician" }));

        await expect(run(deletePost)).rejects.toThrow("errors.itemNotFound");
        expect(m.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("delete: a comment on a readable parent is deleted with the visibility clause", async () => {
        m.buildReadVisibilityFilter.mockResolvedValue(READABLE);
        setRequest({ category: "comments", id: ITEM_A }, makeUserTenant({ role: "technician" }));

        await run(deletePost);

        const [{ operations }] = m.addItemsWithTransaction.mock.calls[0]!;
        expect(readProperty(operations[0], "filter")).toEqual({ _id: ITEM_A, tenantId: TENANT, $and: [READABLE] });
    });

    it("bulkUpdate: builds the visibility once for all ids and 404s on a hidden one", async () => {
        m.buildReadVisibilityFilter.mockResolvedValue(READABLE);
        setRequest(
            { category: "projects", ids: [ITEM_A, ITEM_B], data: { title: "x" } },
            makeUserTenant({ role: "technician" }),
        );

        await expect(run(bulkUpdatePost)).rejects.toThrow("errors.itemNotFound");
        expect(m.buildReadVisibilityFilter).toHaveBeenCalledTimes(1);
        expect(m.updateItemFromDb).toHaveBeenCalledTimes(1);
        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ filterValues: { _id: ITEM_A, tenantId: TENANT, $and: [READABLE] } }),
        );
    });
});
