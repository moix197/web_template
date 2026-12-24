import { describe, it, expect, vi, beforeEach } from "vitest";

// ============================================
// Module-level mocks
// ============================================
// All external collaborators are DI-mocked so the extracted fetchers module
// can be exercised in isolation. Hitting a real DB or auth layer is out of
// scope — Phase 6 proves the extraction is behavior-preserving; the real
// integration is covered by manual QA against /api/getData.

vi.mock("@moix197/db/server", () => ({
    getDataFromDb: vi.fn(async () => []),
    checkIfItemExistsOnDb: vi.fn(async () => ({ _id: "parent1" })),
    getTenantsForUser: vi.fn(async () => [{ _id: "t1" }]),
}));

vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({
    checkUpdatePermission: vi.fn(async () => true),
}));

vi.mock("@moix197/web_auth/src/server/guard", () => ({
    allowedFieldsForAction: vi.fn(() => new Set(["title", "status"])),
}));

// Parent-scoped grants are covered by parentScopedReads.test.ts.
vi.mock("@moix197/web_auth/src/server/helpers", () => ({
    isParentScopedGrant: vi.fn(() => false),
}));

vi.mock("@moix197/helpers/src/visibilitySystem", () => ({
    prepareVisibilityContext: vi.fn(() => ({
        visibilityContext: undefined,
        visibilityConfig: {},
    })),
}));

// Partial mock: stub the DB-touching / query-building helpers, but keep
// `resolveUpcomingConfig` as its real implementation so the warn-spy
// assertions below exercise real code. Importing the *source file*
// (`filterParser.ts`) bypasses the barrel and avoids loading
// `roleHelpers.ts`, which transitively requires `@moix197/auth/config`
// (a subpath the test runner cannot resolve via the `@moix197/` alias).
vi.mock("@moix197/helpers", async () => {
    const filterParser = await import("@moix197/helpers/src/filterParser");
    return {
        ...filterParser,
        buildDataScopeFilter: vi.fn((_category, _cfg, _ut, _tok, filter) => filter ?? {}),
        parseFiltersAndSort: vi.fn(() => ({
            filterQuery: {},
            sortObject: {},
        })),
    };
});

vi.mock("@moix197/helpers/src/arrayFiltering", () => ({
    filterNestedArrays: vi.fn((data) => data),
}));

vi.mock("@/data/config/configs", () => ({
    getConfigByCategory: vi.fn(() => ({
        tasks: { data: { model: "Task" }, defaultFilters: {} },
        projects: {
            data: { model: "Project" },
            defaultFilters: { archived: false },
        },
    })),
}));

vi.mock("@/data/models/models", () => ({
    basicModels: {},
}));

vi.mock("@/data/roles/utils", () => ({
    getRoleOptionsForIndustry: vi.fn(() => [{ id: "owner" }, { id: "user" }]),
}));

import { readFileSync } from "node:fs";
import path from "node:path";

// Import after mocks so the module picks them up
import {
    resolveContext,
    fetchCategoryData,
    applyArrayFiltering,
    DATA_FETCHERS,
    SKIPPED_CATEGORIES,
    fetchDefault,
    hasCustomFetcher,
    type FetchDataParams,
} from "../app/api/getData/fetchers";

import { getDataFromDb } from "@moix197/db/server";
import {
    buildDataScopeFilter,
    parseFiltersAndSort,
} from "@moix197/helpers";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { getConfigByCategory } from "@/data/config/configs";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import type { AuthenticatedUserTenant } from "@moix197/web_auth/src/types";
import { makeCategoryConfig } from "./fixtures/makeCategoryConfig";

function makeUserTenant(
    overrides: Partial<AuthenticatedUserTenant> = {},
): AuthenticatedUserTenant {
    return {
        _id: "ut1",
        userId: "u1",
        role: "member",
        tenantId: { _id: "tenant1", industry: "workshop" },
        ...overrides,
    };
}

/** First argument of the `index`-th getDataFromDb call. */
function dbCall(index = 0) {
    return vi.mocked(getDataFromDb).mock.calls[index]![0];
}

beforeEach(() => {
    vi.clearAllMocks();
});

// ============================================
// resolveContext
// ============================================
describe("resolveContext", () => {
    const userTenant = makeUserTenant();
    const userToken = { id: "u1", role: "user" };

    it("parses filters + builds scope filter + forwards cfgForCat for the category", () => {
        vi.mocked(parseFiltersAndSort).mockReturnValueOnce({
            filterQuery: { status: "open" },
            sortObject: { createdAt: -1 },
        });
        vi.mocked(buildDataScopeFilter).mockImplementationOnce(
            (_category, _cfg, _ut, _tok, filter) => ({
                ...filter,
                scope: "own",
            }),
        );

        const ctx = resolveContext(
            { category: "tasks", filters: "{}", parentCategory: "" },
            userTenant,
            userToken,
        );

        expect(parseFiltersAndSort).toHaveBeenCalledWith("{}", undefined, expect.anything());
        expect(buildDataScopeFilter).toHaveBeenCalled();
        expect(ctx.filterQuery).toEqual({ status: "open", scope: "own" });
        expect(ctx.sortObject).toEqual({ createdAt: -1 });
        expect(ctx.cfgForCat).toEqual(
            expect.objectContaining({ data: { model: "Task" } }),
        );
    });

    it("passes the caller's readable and declared fields to parseFiltersAndSort", () => {
        vi.mocked(allowedFieldsForAction).mockReturnValueOnce(new Set(["title"]));
        vi.mocked(getConfigByCategory).mockReturnValueOnce({
            tasks: makeCategoryConfig("tasks", { forms: { read: { values: [{ name: "title" }, { name: "salary" }] } } }),
        });

        resolveContext(
            { category: "tasks", filters: "{}", parentCategory: "" },
            userTenant,
            userToken,
        );

        const access = vi.mocked(parseFiltersAndSort).mock.calls[0]![2];
        expect([...(access?.readable ?? [])]).toEqual(["title"]);
        expect([...(access?.declared ?? [])].sort()).toEqual(["salary", "title"]);
    });

    it("skips the data scope filter for tenants (read without a membership)", () => {
        resolveContext({ category: "tenants", filters: "{}", parentCategory: "" }, null, userToken);
        expect(buildDataScopeFilter).not.toHaveBeenCalled();
    });

    it("joins readAllowed + '_id' into the select string", () => {
        vi.mocked(allowedFieldsForAction).mockReturnValueOnce(
            new Set(["a", "b"]),
        );

        const ctx = resolveContext(
            { category: "tasks", filters: "{}", parentCategory: "" },
            userTenant,
            userToken,
        );

        expect(ctx.select.split(" ").sort()).toEqual(["_id", "a", "b"]);
    });

    it("forwards cfgForCat.filters.upcoming to parseFiltersAndSort", () => {
        const upcomingConfig = {
            dateField: "eventDate",
            excludeStatuses: ["cancelled", "completed"],
        };
        vi.mocked(getConfigByCategory).mockReturnValueOnce({
            appointments: makeCategoryConfig("appointments", {
                data: { model: "Appointment" },
                filters: { upcoming: upcomingConfig },
            }),
        });

        resolveContext(
            { category: "appointments", filters: "{}", parentCategory: "" },
            userTenant,
            userToken,
        );

        expect(parseFiltersAndSort).toHaveBeenCalledWith(
            "{}",
            upcomingConfig,
            expect.anything(),
        );
    });

    it("downgrades a malformed filters.upcoming (empty dateField) to undefined and warns", () => {
        const warnSpy = vi
            .spyOn(console, "warn")
            .mockImplementation(() => {});
        vi.mocked(getConfigByCategory).mockReturnValueOnce({
            appointments: makeCategoryConfig("appointments", {
                data: { model: "Appointment" },
                filters: { upcoming: { dateField: "" } },
            }),
        });

        resolveContext(
            { category: "appointments", filters: "{}", parentCategory: "" },
            userTenant,
            userToken,
        );

        expect(parseFiltersAndSort).toHaveBeenCalledWith("{}", undefined, expect.anything());
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy.mock.calls[0]![0]).toContain("appointments");
        warnSpy.mockRestore();
    });

    it("passes undefined upcomingConfig (silently) when filters.upcoming is absent", () => {
        const warnSpy = vi
            .spyOn(console, "warn")
            .mockImplementation(() => {});

        resolveContext(
            { category: "tasks", filters: "{}", parentCategory: "" },
            userTenant,
            userToken,
        );

        expect(parseFiltersAndSort).toHaveBeenCalledWith("{}", undefined, expect.anything());
        expect(warnSpy).not.toHaveBeenCalled();
        warnSpy.mockRestore();
    });
});

// ============================================
// DATA_FETCHERS + fetchDefault
// ============================================
describe("DATA_FETCHERS / fetchDefault", () => {
    const baseParams = {
        category: "tasks",
        data: undefined,
        activeTenantId: "tenant1",
        filters: "{}",
        userToken: { id: "u1", role: "user" },
        userTenant: makeUserTenant(),
        cfgForCat: makeCategoryConfig("tasks", { data: { model: "Task" } }),
        select: "title _id",
        filterQuery: { status: "open" },
        sortObject: {},
        visibilityContext: undefined,
        visibilityConfig: undefined,
        limit: undefined,
        skip: undefined,
    } satisfies FetchDataParams;

    it("has override entries for queueJobHistory, roles, tenants, subscriptions, checkoutSessions, fileSystem", () => {
        expect(Object.keys(DATA_FETCHERS).sort()).toEqual([
            "checkoutSessions",
            "fileSystem",
            "queueJobHistory",
            "roles",
            "subscriptions",
            "tenants",
        ]);
    });

    it("queueJobHistory re-redacts job secrets in stored rows (legacy rows written before redaction)", async () => {
        vi.mocked(getDataFromDb).mockResolvedValueOnce([
            {
                _id: "h1",
                status: "completed",
                jobData: {
                    jobType: "verification",
                    to: "user@example.com",
                    magicLink: "https://app/verify?token=SECRET_MARKER",
                    approveUrl: "https://app/invite?code=SECRET_MARKER",
                    html: "<p>SECRET_MARKER</p>",
                },
                returnValue: { to: "user@example.com" },
            },
        ]);

        const rows = await DATA_FETCHERS.queueJobHistory!({ ...baseParams, category: "queueJobHistory" });

        expect(JSON.stringify(rows)).not.toMatch(/SECRET_MARKER|example\.com/);
        expect(rows[0]).toEqual(expect.objectContaining({ _id: "h1", status: "completed" }));
        expect(dbCall().data).toEqual(expect.objectContaining({ tenantId: "tenant1" }));
    });

    it("fetchDefault calls getDataFromDb with tenantId scope + merged filters", async () => {
        await fetchDefault({ ...baseParams });

        expect(getDataFromDb).toHaveBeenCalledTimes(1);
        const call = dbCall();
        expect(call.category).toBe("tasks");
        expect(call.data).toEqual(
            expect.objectContaining({
                tenantId: "tenant1",
                status: "open",
            }),
        );
        expect(call.modelKey).toBe("Task");
    });

    it("fetchDefault wraps baseFilter in $and when cfgForCat has defaultFilters", async () => {
        await fetchDefault({
            ...baseParams,
            category: "projects",
            cfgForCat: makeCategoryConfig("projects", {
                data: { model: "Project" },
                defaultFilters: { archived: false },
            }),
        });

        const and = readProperty(dbCall().data, "$and");
        expect(Array.isArray(and)).toBe(true);
        expect(readProperty(and, "0")).toEqual({ archived: false });
        expect(readProperty(and, "1")).toEqual(
            expect.objectContaining({ tenantId: "tenant1" }),
        );
    });
});

// ============================================
// fetchCategoryData orchestrator
// ============================================
describe("fetchCategoryData", () => {
    const userToken = { id: "u1", role: "user" };
    const userTenant = makeUserTenant();

    it("returns { value, allowed, message } shape on success", async () => {
        vi.mocked(getDataFromDb).mockResolvedValueOnce([{ _id: "a" }]);

        const result = await fetchCategoryData({
            category: "tasks",
            activeTenantId: "tenant1",
            filters: "{}",
            userToken,
            userTenant,
        });

        expect(result).toEqual({
            value: [{ _id: "a" }],
            allowed: true,
            message: expect.stringContaining("tasks"),
        });
    });

    it("returns allowed: false + empty value when user has no readable fields", async () => {
        vi.mocked(allowedFieldsForAction).mockReturnValueOnce(new Set());

        const result = await fetchCategoryData({
            category: "tasks",
            activeTenantId: "tenant1",
            filters: "{}",
            userToken,
            userTenant,
        });

        expect(result).toEqual({
            value: [],
            allowed: false,
            message: expect.stringContaining("No readable fields"),
        });
        // Must short-circuit before issuing any DB call
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("routes SKIPPED_CATEGORIES past the permission gate", async () => {
        vi.mocked(allowedFieldsForAction).mockReturnValueOnce(new Set());

        const result = await fetchCategoryData({
            category: SKIPPED_CATEGORIES[0]!,
            activeTenantId: "tenant1",
            filters: "{}",
            userToken,
            userTenant,
        });

        expect(result.allowed).toBe(true);
    });
});

// ============================================
// applyArrayFiltering
// ============================================
describe("hasCustomFetcher", () => {
    it("is true for every DATA_FETCHERS category, incl. queueJobHistory", () => {
        expect(hasCustomFetcher("queueJobHistory")).toBe(true);
        for (const category of Object.keys(DATA_FETCHERS)) expect(hasCustomFetcher(category)).toBe(true);
    });

    it("is false for plain categories and inherited object keys", () => {
        expect(hasCustomFetcher("tasks")).toBe(false);
        expect(hasCustomFetcher("toString")).toBe(false);
        expect(hasCustomFetcher("__proto__")).toBe(false);
    });
});

// getAssignedItems reads with getDataFromDb directly, so it must refuse
// custom-fetcher categories before any read. Source check: importing the
// route pulls the whole model registry.
describe("getAssignedItems refuses custom-fetcher categories", () => {
    const source = readFileSync(
        path.resolve(__dirname, "../app/api/getAssignedItems/route.ts"),
        "utf8",
    );

    it("rejects them with invalidCategory before reading memberships or items", () => {
        const guard = source.search(
            /if \(hasCustomFetcher\(category\)\) \{\s*throw new UserFacingError\(\{ key: "errors\.invalidCategory", statusCode: 400 \}\)/,
        );
        expect(guard).toBeGreaterThan(-1);
        expect(guard).toBeLessThan(source.indexOf("await getUserMemberships("));
        expect(guard).toBeLessThan(source.indexOf("await getDataFromDb"));
    });
});

describe("applyArrayFiltering", () => {
    it("returns input unchanged when parentItemId/parentCategory are missing", async () => {
        const input = [{ _id: "a" }];
        const out = await applyArrayFiltering(
            input,
            "tasks",
            undefined,
            undefined,
            {},
            "tenant1",
        );
        expect(out).toBe(input);
    });

    it("returns input unchanged when parent config has no related.arrayFilter", async () => {
        const input = [{ _id: "a" }];
        const out = await applyArrayFiltering(input, "tasks", "p1", "parent", {
            parent: makeCategoryConfig("parent", { forms: { update: { related: [{ name: "tasks" }] } } }),
        }, "tenant1");
        expect(out).toBe(input);
    });

    it("looks up the parent item inside the active tenant only", async () => {
        vi.mocked(getDataFromDb).mockResolvedValueOnce([{ _id: "p1" }]);
        await applyArrayFiltering([{ _id: "a" }], "tasks", "p1", "parent", {
            parent: makeCategoryConfig("parent", {
                forms: {
                    update: {
                        related: [
                            {
                                name: "tasks",
                                arrayFilter: { arrayField: "x", arrayIdField: "_id", strategy: "field" },
                            },
                        ],
                    },
                },
            }),
        }, "tenant1");
        expect(dbCall().data).toEqual({
            _id: "p1",
            tenantId: "tenant1",
        });
    });
});

// ============================================
// Tenant isolation (regression: client params must not override tenantId)
// ============================================
describe("tenant isolation", () => {
    const params: FetchDataParams = {
        category: "tasks",
        data: undefined,
        activeTenantId: "tenant1",
        filters: "{}",
        userToken: { id: "u1", role: "user" },
        userTenant: makeUserTenant(),
        cfgForCat: makeCategoryConfig("tasks", { data: { model: "Task" } }),
        select: "title _id",
        filterQuery: {},
        sortObject: {},
        visibilityContext: undefined,
        visibilityConfig: undefined,
        limit: undefined,
        skip: undefined,
    };

    it("fetchDefault ignores tenantId and operators smuggled in the data param", async () => {
        await fetchDefault({
            ...params,
            data: JSON.stringify({
                tenantId: "other",
                _id: "item1",
                $where: "1",
                status: { $ne: null },
            }),
        });
        expect(dbCall().data).toEqual({ _id: "item1", tenantId: "tenant1" });
    });

    it("fetchDefault keeps the server tenantId even if a parsed filter sets tenantId", async () => {
        await fetchDefault({ ...params, filterQuery: { tenantId: "other" } });
        expect(readProperty(dbCall().data, "tenantId")).toBe("tenant1");
    });

    it("subscriptions fetcher never spreads raw client filters into the query", async () => {
        await DATA_FETCHERS.subscriptions!({
            ...params,
            category: "subscriptions",
            filters: JSON.stringify({ parent_id: "tenant1", tenantId: { $ne: null } }),
        });
        expect(dbCall().data).toEqual({
            parent_id: "tenant1",
        });
    });

    it("subscriptions fetcher falls back to the tenant scope for a foreign parent_id", async () => {
        await DATA_FETCHERS.subscriptions!({
            ...params,
            category: "subscriptions",
            filters: JSON.stringify({ parent_id: "other" }),
        });
        expect(dbCall().data).toEqual({
            tenantId: "tenant1",
        });
    });

    it("fileSystem fetcher scopes the parent lookup to the active tenant", async () => {
        const { checkIfItemExistsOnDb } = await import("@moix197/db/server");
        await DATA_FETCHERS.fileSystem!({
            ...params,
            category: "fileSystem",
            filters: JSON.stringify({ parentCategory: "projects", parentItemId: "p1" }),
        });
        expect(vi.mocked(checkIfItemExistsOnDb).mock.calls[0]![0].data).toEqual({
            _id: "p1",
            tenantId: "tenant1",
        });
        expect(readProperty(dbCall().data, "tenantId")).toBe("tenant1");
    });
});
