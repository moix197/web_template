/**
 * Parent-scoped registry grants (`fieldPermissions[cat].read = { tasks: ["*"] }`)
 * cover only the children of one parent item. Runs the real orchestrator,
 * fetchers, guard, roles registry and configs (DB mocked) through both
 * /api/getData (fetchCategoryData) and /api/getBulkData (runBulkData).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    parentRows: [] as unknown[],
    routeConfigs: [] as Array<Record<string, unknown>>,
}));

vi.mock("@moix197/db/server", () => ({
    getDataFromDb: vi.fn(async ({ category }: { category: string }) =>
        category === "tasks" ? mocks.parentRows : [{ _id: `${category}-1` }],
    ),
    checkIfItemExistsOnDb: vi.fn(async () => ({ _id: "parent" })),
    getTenantsForUser: vi.fn(async () => []),
}));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({
    checkUpdatePermission: vi.fn(async () => true),
}));
vi.mock("@moix197/web_auth/src/server/sessionUser", () => ({
    getVerifiedSessionUser: vi.fn(async () => ({ id: "u1", role: "user" })),
}));
vi.mock("@moix197/web_auth", () => ({ authMiddleware: { name: "auth", before: vi.fn() } }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (_handlers: unknown, config: Record<string, unknown>) => {
        mocks.routeConfigs.push(config);
        return () => Promise.resolve(new Response());
    },
}));
vi.mock("../app/api/global/data/systemCategories", () => ({ fetchSystemCategory: vi.fn(async () => []) }));

import { setAuthConfig } from "@moix197/auth/config";
import { getDataFromDb, checkIfItemExistsOnDb } from "@moix197/db/server";
import { requireUserWithRole } from "@moix197/web_auth/src/server/guard";
import { industryRoleRegistry } from "@/data/roles/registry";
import { runBulkData } from "../app/api/getBulkData/route";
import { fetchCategoryData } from "../app/api/getData/fetchers";
import "../app/api/getData/route";
import type { AuthenticatedUserTenant } from "@moix197/web_auth/src/types";
import { makeItemLookup } from "@moix197/web_auth/src/__tests__/lookupMocks";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const TASK = "64b7f0c2a1b2c3d4e5f60740";
const OTHER_TASK = "64b7f0c2a1b2c3d4e5f60741";

function makeUserTenant(role: string, industry = "weddings"): AuthenticatedUserTenant {
    return { _id: "64b7f0c2a1b2c3d4e5f60730", userId: "64b7f0c2a1b2c3d4e5f60731", role, tenantId: { _id: TENANT, industry } };
}

type ScopeParams = { parentCategory?: string; parentItemId?: string; filters?: string };

function readAs(role: string, category: string, scope: ScopeParams = {}) {
    return fetchCategoryData({
        category,
        activeTenantId: TENANT,
        filters: scope.filters ?? "{}",
        parentCategory: scope.parentCategory,
        parentItemId: scope.parentItemId,
        userToken: { id: "u1", role: "user" },
        userTenant: makeUserTenant(role),
    });
}

type DbCall = { category: string; data: Record<string, unknown>; select?: string; visibilityContext?: unknown };

function dbCalls(category: string): DbCall[] {
    return vi
        .mocked(getDataFromDb)
        .mock.calls.map(([args]) => args as DbCall)
        .filter((args) => args.category === category);
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.parentRows = [{ _id: TASK }];
});

describe("parent-scoped comments (videographer/editor: comments.read { tasks: ['*'] })", () => {
    it.each(["videographer", "editor"])("%s: parentCategory without parentItemId reads nothing", async (role) => {
        const result = await readAs(role, "comments", { parentCategory: "tasks" });
        expect(result).toEqual(expect.objectContaining({ value: [], allowed: false }));
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("same through /api/getBulkData", async () => {
        const { result } = await runBulkData(
            { requests: [{ category: "comments", parentCategory: "tasks" }], activeTenantId: TENANT },
            { id: "u1", role: "user" },
            makeUserTenant("videographer"),
        );
        expect(result.results.comments).toEqual({ value: [], allowed: false });
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it.each(["not-an-id", "", `${TASK}x`])("rejects a non-ObjectId parentItemId %j", async (parentItemId) => {
        const result = await readAs("editor", "comments", { parentCategory: "tasks", parentItemId });
        expect(result.allowed).toBe(false);
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it.each(["__proto__", "constructor", "toString", "weddings", "TASKS", " tasks"])(
        "rejects parentCategory %j without throwing",
        async (parentCategory) => {
            const result = await readAs("editor", "comments", { parentCategory, parentItemId: TASK });
            expect(result.allowed).toBe(false);
            expect(dbCalls("comments")).toEqual([]);
        },
    );

    it("denies when the caller cannot read the parent item (other member's / foreign / missing)", async () => {
        mocks.parentRows = [];
        const result = await readAs("videographer", "comments", { parentCategory: "tasks", parentItemId: TASK });
        expect(result).toEqual(expect.objectContaining({ value: [], allowed: false }));
        expect(dbCalls("comments")).toEqual([]);
    });

    it("checks the parent through the normal read path (tenant, id, visibility)", async () => {
        await readAs("videographer", "comments", { parentCategory: "tasks", parentItemId: TASK });
        const [parentQuery] = dbCalls("tasks");
        expect(parentQuery!.data).toEqual(expect.objectContaining({ _id: TASK, tenantId: TENANT }));
        expect(parentQuery!.visibilityContext).toEqual(expect.objectContaining({ tenantId: TENANT, userRole: "videographer" }));
        expect((parentQuery!.visibilityContext as { isTenantOwner?: boolean }).isTenantOwner).toBeFalsy();
    });

    it("pins the child query to the verified parent; client filters cannot widen it", async () => {
        const result = await readAs("videographer", "comments", {
            parentCategory: "tasks",
            parentItemId: TASK,
            filters: JSON.stringify({ scopeId: OTHER_TASK, scope: "projects" }),
        });
        expect(result.allowed).toBe(true);
        const [childQuery] = dbCalls("comments");
        expect(childQuery!.data).toEqual(
            expect.objectContaining({ tenantId: TENANT, scope: "tasks", scopeId: TASK }),
        );
    });

    it("leaves roles without a parent-scoped grant unchanged (admin reads comments unscoped)", async () => {
        const result = await readAs("admin", "comments");
        expect(result.allowed).toBe(true);
        expect(dbCalls("tasks")).toEqual([]);
        expect(dbCalls("comments")[0]!.data).not.toHaveProperty("scopeId");
    });
});

describe("parent-scoped fileSystem (fileSystem.read { tasks: ['*'], weddings: [] })", () => {
    it("parentCategory without parentItemId reads nothing (incl. legacy filter-level parent)", async () => {
        const result = await readAs("editor", "fileSystem", {
            parentCategory: "tasks",
            filters: JSON.stringify({ parentCategory: "tasks", parentItemId: TASK }),
        });
        expect(result.allowed).toBe(false);
        expect(getDataFromDb).not.toHaveBeenCalled();
        expect(checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });

    it("reads only files under the verified parent; the request-level parent beats filters", async () => {
        const result = await readAs("editor", "fileSystem", {
            parentCategory: "tasks",
            parentItemId: TASK,
            filters: JSON.stringify({ parentCategory: "tasks", parentItemId: OTHER_TASK }),
        });
        expect(result.allowed).toBe(true);
        const [fileQuery] = dbCalls("fileSystems");
        expect(fileQuery!.data).toEqual({ tenantId: TENANT, isDirectory: false, rootName: TASK });
    });

    it("denies files of a parent the caller cannot read", async () => {
        mocks.parentRows = [];
        const result = await readAs("videographer", "fileSystem", { parentCategory: "tasks", parentItemId: TASK });
        expect(result.allowed).toBe(false);
        expect(dbCalls("fileSystems")).toEqual([]);
    });
});

describe("hostile category strings", () => {
    const HOSTILE = ["*", "plans:*", "__proto__", "constructor", " plans", "PLANS", "plans "];

    it.each(HOSTILE)("getBulkData: %j is denied without a DB query (weddings owner)", async (category) => {
        const { result } = await runBulkData(
            { requests: [{ category }], activeTenantId: TENANT },
            { id: "u1", role: "user" },
            makeUserTenant("owner"),
        );
        expect(Object.getOwnPropertyDescriptor(result.results, category)?.value ?? result.results[category]).toEqual(
            { value: [], allowed: false },
        );
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it.each(HOSTILE)("getData route gate rejects %j for a videographer", async (category) => {
        await expect(getDataGate(category, "videographer")).rejects.toThrow();
    });

    it("getData route gate still admits a held grant (videographer tasks:read)", async () => {
        await expect(getDataGate("tasks", "videographer")).resolves.toEqual(
            expect.objectContaining({ userTenant: expect.objectContaining({ role: "videographer" }) }),
        );
    });
});

type GetDataAuth = { permissionsFrom: (ctx: { searchParams: URLSearchParams }) => string[] };

function getDataGate(category: string, role: string) {
    const auth = mocks.routeConfigs.map((cfg) => cfg.auth as GetDataAuth).find((a) => a?.permissionsFrom);
    if (!auth) throw new Error("getData route config not captured");
    const requiredPermissions = auth.permissionsFrom({ searchParams: new URLSearchParams({ category }) });
    return requireUserWithRole({
        req: new Request("http://localhost/api/getData"),
        allowedSystemRoles: ["owner", "user", "viewer"],
        requiredPermissions,
        configsForCategory: {},
        category: "userTenants",
        data: { tenantId: TENANT },
        checkIfItemExistsOnDb: makeItemLookup(async () => makeUserTenant(role)),
    });
}
