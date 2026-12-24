import { describe, it, expect, vi, beforeEach } from "vitest";

// ============================================
// Module-level mocks
// ============================================
// The route's orchestration (tenant check, enumeration cap,
// Promise.allSettled fan-out, error normalization) is exercised through
// the pure `runBulkData(body, userToken, userTenant)` helper so tests do
// not need to enter the ALS scope. Auth is no longer the route's
// responsibility — it runs in `authMiddleware` (covered by
// `packages/web_auth/src/__tests__/authMiddleware.test.ts`). The auth
// shape registered via `routeConfig.auth` is exercised end-to-end by
// `composeMiddleware`'s suite.

// Stub @moix197/web_auth to short-circuit the deep import chain that the
// route's transitive dependency on `customApiHandler` pulls in (guard →
// config → @moix197/auth/config). The real auth surface is exercised via
// the authMiddleware tests; this test only needs the orchestrator path.
vi.mock("@moix197/web_auth", () => ({
    authMiddleware: { name: "auth", before: vi.fn() },
}));

// `@moix197/helpers` barrel transitively imports `roleHelpers.ts` which
// requires the `@moix197/auth/config` subpath the test alias cannot
// resolve. Source the surface from `filterParser` directly to keep the
// helpers symbols importable without dragging the role helpers in.
vi.mock("@moix197/helpers", async () => {
    const filterParser = await import("@moix197/helpers/src/filterParser");
    return { ...filterParser };
});

vi.mock("../app/api/getData/fetchers", () => ({
    fetchCategoryData: vi.fn(),
}));

vi.mock("../app/api/global/data/systemCategories", () => ({
    fetchSystemCategory: vi.fn(async () => [{ _id: "sys-1" }]),
}));

// setupAuth/setupFileExplorer/setupMailer are invoked by customApiHandler
// the first time a route is invoked; short-circuit them so the test
// doesn't drag in mongo/mailer modules.
vi.mock("@/config/setupAuth", () => ({ setupAuth: vi.fn() }));
vi.mock("@/config/setupFileExplorer", () => ({ setupFileExplorer: vi.fn() }));
vi.mock("@/config/setupMailer", () => ({ setupMailer: vi.fn() }));

// Models barrel transitively loads every Mongoose model. `customApiHandler`
// imports it so it can inject `basicModels` into the auth defaults; in
// this test the auth path is mocked away, so an empty registry suffices.
vi.mock("@/data/models/models", () => ({ basicModels: {} }));

// The exported HTTP handler (`POST = customApiHandler(...)`) builds the
// middleware chain at module import time and would call `withAuthDefaults`,
// which throws when `NEXTAUTH_SECRET` is unset. The test only exercises
// `runBulkData` directly, so stub `customApiHandler` to a no-op factory.
vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: () => () => Promise.resolve(new Response()),
}));

import { fetchCategoryData } from "../app/api/getData/fetchers";
import { fetchSystemCategory } from "../app/api/global/data/systemCategories";
import { runBulkData } from "../app/api/getBulkData/route";
import type { AuthenticatedUserTenant } from "@moix197/web_auth/src/types";

const VALID_TENANT_ID = "tenant1";

const VALID_USER_TENANT: AuthenticatedUserTenant = {
    _id: "ut1",
    userId: "u1",
    role: "member",
    tenantId: { _id: { toString: () => VALID_TENANT_ID }, industry: "workshop" },
};

const VALID_USER_TOKEN = { id: "u1", role: "user" };

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchCategoryData).mockImplementation(async ({ category }) => ({
        value: [{ _id: `${category}-1` }],
        allowed: true,
        message: `${category} ok`,
    }));
});

describe("POST /api/getBulkData (runBulkData orchestrator)", () => {
    it("returns data for multiple categories in a single response", async () => {
        const { result } = await runBulkData(
            {
                requests: [{ category: "tasks" }, { category: "projects" }],
                activeTenantId: VALID_TENANT_ID,
            },
            VALID_USER_TOKEN,
            VALID_USER_TENANT,
        );

        expect(Object.keys(result.results).sort()).toEqual(["projects", "tasks"]);
        expect(result.results.tasks).toEqual({
            value: [{ _id: "tasks-1" }],
            allowed: true,
        });
        expect(result.results.projects!.allowed).toBe(true);
        expect(fetchCategoryData).toHaveBeenCalledTimes(2);
    });

    it("per-category failure does not block other categories (Promise.allSettled)", async () => {
        vi.mocked(fetchCategoryData).mockImplementation(
            async ({ category }) => {
                if (category === "tasks") throw new Error("boom");
                return {
                    value: [{ _id: `${category}-1` }],
                    allowed: true,
                    message: "ok",
                };
            },
        );

        const { result } = await runBulkData(
            {
                requests: [{ category: "tasks" }, { category: "projects" }],
                activeTenantId: VALID_TENANT_ID,
            },
            VALID_USER_TOKEN,
            VALID_USER_TENANT,
        );

        expect(result.results.tasks).toEqual({
            value: [],
            allowed: false,
            error: "boom",
        });
        expect(result.results.projects!.allowed).toBe(true);
    });

    it("routes system.* entries to fetchSystemCategory — NOT fetchCategoryData (SYSTEM_TENANT_ID scope)", async () => {
        await runBulkData(
            {
                requests: [{ category: "system.plans" }],
                activeTenantId: VALID_TENANT_ID,
            },
            VALID_USER_TOKEN,
            VALID_USER_TENANT,
        );

        expect(fetchSystemCategory).toHaveBeenCalledTimes(1);
        expect(fetchSystemCategory).toHaveBeenCalledWith("plans");
        expect(fetchCategoryData).not.toHaveBeenCalled();
    });

    it("does not call the tenant-scoped fetcher for system.* even when mixed with tenant entries", async () => {
        await runBulkData(
            {
                requests: [
                    { category: "system.plans" },
                    { category: "tasks" },
                ],
                activeTenantId: VALID_TENANT_ID,
            },
            VALID_USER_TOKEN,
            VALID_USER_TENANT,
        );

        expect(fetchSystemCategory).toHaveBeenCalledTimes(1);
        expect(fetchSystemCategory).toHaveBeenCalledWith("plans");
        expect(fetchCategoryData).toHaveBeenCalledTimes(1);
        const tenantCall = vi.mocked(fetchCategoryData).mock.calls[0]![0];
        expect(tenantCall.category).toBe("tasks");
    });

    it("propagates fetchSystemCategory rejection as a per-category error (allow-list enforced downstream)", async () => {
        vi.mocked(fetchSystemCategory).mockRejectedValueOnce(
            new Error("Invalid category provided"),
        );

        const { result } = await runBulkData(
            {
                requests: [{ category: "system.notAllowed" }],
                activeTenantId: VALID_TENANT_ID,
            },
            VALID_USER_TOKEN,
            VALID_USER_TENANT,
        );

        expect(result.results["system.notAllowed"]).toEqual({
            value: [],
            allowed: false,
            error: "Invalid category provided",
        });
    });

    it("surfaces system.* results under the request's original key", async () => {
        const { result } = await runBulkData(
            {
                requests: [{ category: "system.plans" }],
                activeTenantId: VALID_TENANT_ID,
            },
            VALID_USER_TOKEN,
            VALID_USER_TENANT,
        );

        expect(Object.keys(result.results)).toEqual(["system.plans"]);
        expect(result.results["system.plans"]!.allowed).toBe(true);
    });

    it("a role with no readable fields for a category gets { allowed: false, value: [] } without DB access (defense-in-depth for empty requiredPermissions)", async () => {
        // `fetchCategoryData` is the second-layer permission gate: when
        // `allowedFieldsForAction` returns an empty set, it short-circuits
        // before issuing a DB query. This simulates that branch — exercised
        // directly in `getData-fetchers.test.ts` — from the bulk route's
        // perspective so the end-to-end behavior is pinned here too.
        vi.mocked(fetchCategoryData).mockImplementationOnce(async () => ({
            value: [],
            allowed: false,
            message: "No readable fields for tasks",
        }));

        const { result } = await runBulkData(
            {
                requests: [{ category: "tasks" }],
                activeTenantId: VALID_TENANT_ID,
            },
            VALID_USER_TOKEN,
            VALID_USER_TENANT,
        );
        expect(result.results.tasks).toEqual({ value: [], allowed: false });
    });

    it("rejects requests whose activeTenantId differs from the session tenantId", async () => {
        await expect(
            runBulkData(
                {
                    requests: [{ category: "tasks" }],
                    activeTenantId: "some-other-tenant",
                },
                VALID_USER_TOKEN,
                VALID_USER_TENANT,
            ),
        ).rejects.toMatchObject({ translationKey: "errors.forbidden", statusCode: 403 });
        expect(fetchCategoryData).not.toHaveBeenCalled();
    });

    it("rejects requests with more than 20 categories (enumeration cap)", async () => {
        const requests = Array.from({ length: 21 }, (_, i) => ({
            category: `cat${i}`,
        }));

        await expect(
            runBulkData(
                { requests, activeTenantId: VALID_TENANT_ID },
                VALID_USER_TOKEN,
                VALID_USER_TENANT,
            ),
        ).rejects.toMatchObject({
            translationKey: "errors.bulkRequestsTooMany",
            translationArgs: { max: 20 },
            statusCode: 400,
        });
        expect(fetchCategoryData).not.toHaveBeenCalled();
    });

    it("normalizes permission-flavored errors to 'Not authorized' in the response", async () => {
        vi.mocked(fetchCategoryData).mockImplementation(
            async ({ category }) => {
                if (category === "tasks") {
                    throw new Error("Missing permission: tasks:read");
                }
                return { value: [], allowed: true, message: "" };
            },
        );

        const { result } = await runBulkData(
            {
                requests: [{ category: "tasks" }, { category: "projects" }],
                activeTenantId: VALID_TENANT_ID,
            },
            VALID_USER_TOKEN,
            VALID_USER_TENANT,
        );

        expect(result.results.tasks!.error).toBe("Not authorized");
        expect(result.results.tasks!.value).toEqual([]);
        expect(result.results.tasks!.allowed).toBe(false);
    });

    it("rejects empty requests array", async () => {
        await expect(
            runBulkData(
                { requests: [], activeTenantId: VALID_TENANT_ID },
                VALID_USER_TOKEN,
                VALID_USER_TENANT,
            ),
        ).rejects.toMatchObject({ translationKey: "errors.bulkRequestsRequired", statusCode: 400 });
    });

    it("rejects request missing activeTenantId", async () => {
        await expect(
            runBulkData(
                { requests: [{ category: "tasks" }] },
                VALID_USER_TOKEN,
                VALID_USER_TENANT,
            ),
        ).rejects.toMatchObject({ translationKey: "errors.activeTenantIdRequired", statusCode: 400 });
    });
});
