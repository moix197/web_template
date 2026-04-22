import { describe, it, expect, vi, beforeEach } from "vitest";

// ============================================
// Module-level mocks
// ============================================
// The route delegates to two collaborators: `requireUserWithRole` (auth) and
// `fetchCategoryData` (the Phase 6 orchestrator). Both are stubbed at module
// scope so the route's orchestration — tenant check, enumeration cap,
// Promise.allSettled fan-out, error normalization — is exercised in isolation.
// End-to-end correctness of the fetcher path is proven by getData-fetchers.test.ts.

vi.mock("@moix197/web_auth", () => ({
    requireUserWithRole: vi.fn(),
}));

vi.mock("../app/api/getData/fetchers", () => ({
    fetchCategoryData: vi.fn(),
}));

vi.mock("../app/api/global/data/route", () => ({
    fetchSystemCategory: vi.fn(async () => [{ _id: "sys-1" }]),
}));

// setupAuth/setupFileExplorer/setupMailer are invoked by customApiHandler; we
// short-circuit them so the test doesn't drag in mongo/mailer modules.
vi.mock("@/config/setupAuth", () => ({ setupAuth: vi.fn() }));
vi.mock("@/config/setupFileExplorer", () => ({ setupFileExplorer: vi.fn() }));
vi.mock("@/config/setupMailer", () => ({ setupMailer: vi.fn() }));

import { requireUserWithRole } from "@moix197/web_auth";
import { fetchCategoryData } from "../app/api/getData/fetchers";
import { fetchSystemCategory } from "../app/api/global/data/route";
import { getBulkDataRoute } from "../app/api/getBulkData/route";

const VALID_TENANT_ID = "tenant1";

const VALID_USER_TENANT = {
    _id: "ut1",
    role: "member",
    tenantId: { _id: { toString: () => VALID_TENANT_ID }, industry: "weddings" },
};

const VALID_USER_TOKEN = { id: "u1", role: "user" };

function buildRequest(body: unknown) {
    return new Request("http://x/api/getBulkData", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    (requireUserWithRole as any).mockResolvedValue({
        userToken: VALID_USER_TOKEN,
        userTenant: VALID_USER_TENANT,
    });
    (fetchCategoryData as any).mockImplementation(async ({ category }: any) => ({
        value: [{ _id: `${category}-1` }],
        allowed: true,
        message: `${category} ok`,
    }));
});

describe("POST /api/getBulkData", () => {
    it("returns data for multiple categories in a single response", async () => {
        const req = buildRequest({
            requests: [{ category: "tasks" }, { category: "projects" }],
            activeTenantId: VALID_TENANT_ID,
        });

        const { result } = await getBulkDataRoute(req);

        expect(Object.keys(result.results).sort()).toEqual(["projects", "tasks"]);
        expect(result.results.tasks).toEqual({
            value: [{ _id: "tasks-1" }],
            allowed: true,
        });
        expect(result.results.projects.allowed).toBe(true);
        expect(fetchCategoryData).toHaveBeenCalledTimes(2);
    });

    it("invokes requireUserWithRole ONCE regardless of request count", async () => {
        const req = buildRequest({
            requests: [
                { category: "tasks" },
                { category: "projects" },
                { category: "invoices" },
            ],
            activeTenantId: VALID_TENANT_ID,
        });

        await getBulkDataRoute(req);

        expect(requireUserWithRole).toHaveBeenCalledTimes(1);
        expect(requireUserWithRole).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userTenants",
                action: "read",
                data: { tenantId: VALID_TENANT_ID },
                // Wildcard is required to trigger the real guard's userTenant
                // lookup (guard.ts:74) without imposing a per-category perm
                // check; see route.ts header comment.
                allowedTenantRoles: ["*"],
            }),
        );
    });

    it("per-category failure does not block other categories (Promise.allSettled)", async () => {
        (fetchCategoryData as any).mockImplementation(
            async ({ category }: any) => {
                if (category === "tasks") throw new Error("boom");
                return {
                    value: [{ _id: `${category}-1` }],
                    allowed: true,
                    message: "ok",
                };
            },
        );

        const req = buildRequest({
            requests: [{ category: "tasks" }, { category: "projects" }],
            activeTenantId: VALID_TENANT_ID,
        });

        const { result } = await getBulkDataRoute(req);

        expect(result.results.tasks).toEqual({
            value: [],
            allowed: false,
            error: "boom",
        });
        expect(result.results.projects.allowed).toBe(true);
    });

    it("routes system.* entries to fetchSystemCategory — NOT fetchCategoryData (SYSTEM_TENANT_ID scope)", async () => {
        const req = buildRequest({
            requests: [{ category: "system.plans" }],
            activeTenantId: VALID_TENANT_ID,
        });

        await getBulkDataRoute(req);

        expect(fetchSystemCategory).toHaveBeenCalledTimes(1);
        expect(fetchSystemCategory).toHaveBeenCalledWith("plans");
        expect(fetchCategoryData).not.toHaveBeenCalled();
    });

    it("does not call the tenant-scoped fetcher for system.* even when mixed with tenant entries", async () => {
        const req = buildRequest({
            requests: [
                { category: "system.plans" },
                { category: "tasks" },
            ],
            activeTenantId: VALID_TENANT_ID,
        });

        await getBulkDataRoute(req);

        expect(fetchSystemCategory).toHaveBeenCalledTimes(1);
        expect(fetchSystemCategory).toHaveBeenCalledWith("plans");
        expect(fetchCategoryData).toHaveBeenCalledTimes(1);
        const tenantCall = (fetchCategoryData as any).mock.calls[0][0];
        expect(tenantCall.category).toBe("tasks");
    });

    it("propagates fetchSystemCategory rejection as a per-category error (allow-list enforced downstream)", async () => {
        (fetchSystemCategory as any).mockRejectedValueOnce(
            new Error("Invalid category provided"),
        );

        const req = buildRequest({
            requests: [{ category: "system.notAllowed" }],
            activeTenantId: VALID_TENANT_ID,
        });

        const { result } = await getBulkDataRoute(req);

        expect(result.results["system.notAllowed"]).toEqual({
            value: [],
            allowed: false,
            error: "Invalid category provided",
        });
    });

    it("surfaces system.* results under the request's original key", async () => {
        const req = buildRequest({
            requests: [{ category: "system.plans" }],
            activeTenantId: VALID_TENANT_ID,
        });

        const { result } = await getBulkDataRoute(req);

        expect(Object.keys(result.results)).toEqual(["system.plans"]);
        expect(result.results["system.plans"].allowed).toBe(true);
    });

    it("a role with no readable fields for a category gets { allowed: false, value: [] } without DB access (defense-in-depth for empty requiredPermissions)", async () => {
        // `fetchCategoryData` is the second-layer permission gate: when
        // `allowedFieldsForAction` returns an empty set, it short-circuits
        // before issuing a DB query. This simulates that branch — exercised
        // directly in `getData-fetchers.test.ts` — from the bulk route's
        // perspective so the end-to-end behavior is pinned here too.
        (fetchCategoryData as any).mockImplementationOnce(async () => ({
            value: [],
            allowed: false,
            message: "No readable fields for tasks",
        }));

        const req = buildRequest({
            requests: [{ category: "tasks" }],
            activeTenantId: VALID_TENANT_ID,
        });

        const { result } = await getBulkDataRoute(req);
        expect(result.results.tasks).toEqual({ value: [], allowed: false });
    });

    it("rejects unauthenticated requests (requireUserWithRole throws)", async () => {
        (requireUserWithRole as any).mockRejectedValue(new Error("Not authorized"));

        const req = buildRequest({
            requests: [{ category: "tasks" }],
            activeTenantId: VALID_TENANT_ID,
        });

        await expect(getBulkDataRoute(req)).rejects.toThrow("Not authorized");
        expect(fetchCategoryData).not.toHaveBeenCalled();
    });

    it("rejects requests whose activeTenantId differs from the session tenantId", async () => {
        const req = buildRequest({
            requests: [{ category: "tasks" }],
            activeTenantId: "some-other-tenant",
        });

        await expect(getBulkDataRoute(req)).rejects.toThrow("Forbidden");
        expect(fetchCategoryData).not.toHaveBeenCalled();
    });

    it("rejects requests with more than 20 categories (enumeration cap)", async () => {
        const requests = Array.from({ length: 21 }, (_, i) => ({
            category: `cat${i}`,
        }));

        const req = buildRequest({
            requests,
            activeTenantId: VALID_TENANT_ID,
        });

        await expect(getBulkDataRoute(req)).rejects.toThrow(/maximum of 20/);
        expect(requireUserWithRole).not.toHaveBeenCalled();
        expect(fetchCategoryData).not.toHaveBeenCalled();
    });

    it("normalizes permission-flavored errors to 'Not authorized' in the response", async () => {
        (fetchCategoryData as any).mockImplementation(
            async ({ category }: any) => {
                if (category === "tasks") {
                    throw new Error("Missing permission: tasks:read");
                }
                return { value: [], allowed: true, message: "" };
            },
        );

        const req = buildRequest({
            requests: [{ category: "tasks" }, { category: "projects" }],
            activeTenantId: VALID_TENANT_ID,
        });

        const { result } = await getBulkDataRoute(req);

        expect(result.results.tasks.error).toBe("Not authorized");
        expect(result.results.tasks.value).toEqual([]);
        expect(result.results.tasks.allowed).toBe(false);
    });

    it("rejects empty requests array", async () => {
        const req = buildRequest({
            requests: [],
            activeTenantId: VALID_TENANT_ID,
        });

        await expect(getBulkDataRoute(req)).rejects.toThrow(/non-empty/);
    });

    it("rejects request missing activeTenantId", async () => {
        const req = buildRequest({ requests: [{ category: "tasks" }] });

        await expect(getBulkDataRoute(req)).rejects.toThrow(/activeTenantId/);
    });
});
