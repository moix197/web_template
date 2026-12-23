/**
 * /api/getBulkData has no route-level `${cat}:read` check; the per-category
 * gate is allowedFieldsForAction inside fetchCategoryData. Runs the real
 * orchestrator, fetchers, guard, roles registry and configs (DB mocked) so a
 * role without `cat:read` gets `allowed: false` for that category only.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/db/server", () => ({
    getDataFromDb: vi.fn(async ({ category }: { category: string }) => [{ _id: `${category}-1` }]),
    checkIfItemExistsOnDb: vi.fn(),
    getTenantsForUser: vi.fn(async () => []),
}));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({ checkUpdatePermission: vi.fn() }));
vi.mock("@moix197/helpers/src/visibilitySystem", () => ({
    prepareVisibilityContext: vi.fn(() => ({ visibilityContext: undefined, visibilityConfig: undefined })),
}));
// Data-scope filtering (owner/assignee narrowing) is out of scope here.
vi.mock("@moix197/helpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/helpers")>()),
    buildDataScopeFilter: vi.fn((_category: string, _cfg: unknown, _ut: unknown, _tok: unknown, filter: unknown) => filter ?? {}),
}));
vi.mock("@moix197/web_auth", () => ({ authMiddleware: { name: "auth", before: vi.fn() } }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: () => () => Promise.resolve(new Response()),
}));
vi.mock("../app/api/global/data/systemCategories", () => ({ fetchSystemCategory: vi.fn(async () => []) }));

import { setAuthConfig } from "@moix197/auth/config";
import { getDataFromDb } from "@moix197/db/server";
import { industryRoleRegistry } from "@/data/roles/registry";
import { runBulkData } from "../app/api/getBulkData/route";
import type { AuthenticatedUserTenant } from "@moix197/web_auth/src/types";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

const TENANT = "64b7f0c2a1b2c3d4e5f60718";

function makeUserTenant(role: string, industry = "weddings"): AuthenticatedUserTenant {
    return { _id: "64b7f0c2a1b2c3d4e5f60730", userId: "64b7f0c2a1b2c3d4e5f60731", role, tenantId: { _id: TENANT, industry } };
}

async function bulkRead(role: string, categories: string[], industry = "weddings") {
    const { result } = await runBulkData(
        { requests: categories.map((category) => ({ category })), activeTenantId: TENANT },
        { id: "u1", role: "user" },
        makeUserTenant(role, industry),
    );
    return result.results;
}

function queriedCategories(): string[] {
    return vi.mocked(getDataFromDb).mock.calls.map(([args]) => (args as { category: string }).category);
}

beforeEach(() => vi.clearAllMocks());

describe("getBulkData per-category read permission", () => {
    it("denies categories the role holds no read grant for, without querying them", async () => {
        const results = await bulkRead("videographer", ["plans", "addons", "deliverables", "tasks"]);

        for (const category of ["plans", "addons", "deliverables"]) {
            expect(results[category]).toEqual({ value: [], allowed: false });
        }
        expect(results.tasks).toEqual({ value: [{ _id: "tasks-1" }], allowed: true });
        expect(queriedCategories()).toEqual(["tasks"]);
    });

    it.each(["projectDirector", "projectLead"])("denies the userTenants directory to %s", async (role) => {
        const results = await bulkRead(role, ["userTenants"]);
        expect(results.userTenants).toEqual({ value: [], allowed: false });
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("still serves a role holding 'cat:*' (weddings admin, plans:*)", async () => {
        const results = await bulkRead("admin", ["plans", "addons"]);
        expect(results.plans!.allowed).toBe(true);
        expect(results.addons!.allowed).toBe(true);
    });

    it("still serves a role holding '*' (gyms owner)", async () => {
        const results = await bulkRead("owner", ["plans", "contacts"], "gyms");
        expect(results.plans!.allowed).toBe(true);
        expect(results.contacts!.allowed).toBe(true);
    });

    it("still serves a fieldPermissions-only read (videographer projects)", async () => {
        const results = await bulkRead("videographer", ["projects"]);
        expect(results.projects!.allowed).toBe(true);
        const select = vi.mocked(getDataFromDb).mock.calls[0]![0] as { select: string };
        expect(select.select.split(" ").sort()).toEqual(["_id", "seqId", "title"]);
    });
});
