import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    routeConfig: {} as Record<string, any>,
    handler: null as unknown,
    checkIfItemExistsOnDb: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { GET: () => unknown }, config: Record<string, any>) => {
        mocks.routeConfig = config;
        mocks.handler = handlers.GET;
        return handlers.GET;
    },
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string }) {
            super(params.key);
        }
    },
    getRequestContext: vi.fn(),
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/config/configs", () => ({ getConfigByCategory: vi.fn() }));
vi.mock("@moix197/web_auth", () => ({ filterConfigsForUser: vi.fn() }));
vi.mock("@/data/roles/registry", () => ({ industryRoleRegistry: {} }));
vi.mock("@moix197/db/server/crud", () => ({
    checkIfItemExistsOnDb: mocks.checkIfItemExistsOnDb,
}));
vi.mock("@moix197/web_auth/src/server/sessionUser", () => ({
    getVerifiedSessionUser: vi.fn(async () => ({ id: "u1", role: "user" })),
}));

import "../app/api/getFilteredConfigs/route";
import { requireUserWithRole } from "@moix197/web_auth/src/server/guard";
import type { AuthenticatedUserTenant } from "@moix197/web_auth/src/types";
import { makeItemLookup } from "@moix197/web_auth/src/__tests__/lookupMocks";

const resolveTenantId = (slug: string | null) =>
    mocks.routeConfig.auth.tenantIdFrom({
        searchParams: new URLSearchParams(slug ? { tenantSlug: slug } : {}),
    });

describe("GET /api/getFilteredConfigs tenantIdFrom", () => {
    beforeEach(() => {
        mocks.checkIfItemExistsOnDb.mockReset();
    });

    it("resolves a known slug to its tenant id", async () => {
        mocks.checkIfItemExistsOnDb.mockResolvedValue({ _id: "64b000000000000000000001" });
        await expect(resolveTenantId("acme")).resolves.toBe("64b000000000000000000001");
        expect(mocks.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "tenants", data: { slug: "acme" }, skipNotFound: true }),
        );
    });

    it("does not reveal unknown slugs before auth (leaves rejection to the guard)", async () => {
        mocks.checkIfItemExistsOnDb.mockResolvedValue(null);
        await expect(resolveTenantId("does-not-exist")).resolves.toBeUndefined();
    });

    it("still requires a slug", async () => {
        await expect(resolveTenantId(null)).rejects.toThrow("errors.tenantSlugRequired");
    });
});

// The route reads only the caller's own membership (role + industry), so the
// gate is an active membership, not a tenant-wide `userTenants:read` that
// e.g. weddings projectDirector or gyms trainer lack.
describe("GET /api/getFilteredConfigs auth gate", () => {
    const TENANT = "64b000000000000000000001";

    function runGate(membership: AuthenticatedUserTenant | null) {
        const auth = mocks.routeConfig.auth;
        return requireUserWithRole({
            req: new Request("http://localhost/api/getFilteredConfigs"),
            allowedSystemRoles: auth.systemRoles,
            allowedTenantRoles: auth.tenantRolesFrom({}),
            requiredPermissions: auth.requiredPermissions,
            configsForCategory: {},
            category: "userTenants",
            data: { tenantId: TENANT },
            checkIfItemExistsOnDb: makeItemLookup(async () => membership),
        });
    }

    it("does not require a tenant-wide userTenants:read", () => {
        expect(mocks.routeConfig.auth.requiredPermissions).toEqual([]);
        expect(mocks.routeConfig.auth.permissionsFrom).toBeUndefined();
    });

    it.each([
        ["weddings", "projectDirector"],
        ["weddings", "guest"],
        ["gyms", "trainer"],
        ["gyms", "viewer"],
    ])("admits an active %s/%s member", async (industry, role) => {
        const membership = { _id: "ut1", userId: "64b000000000000000000002", role, tenantId: { _id: TENANT, industry } };
        await expect(runGate(membership)).resolves.toEqual(
            expect.objectContaining({ userTenant: membership }),
        );
    });

    it("looks up only an active membership of the requested tenant", async () => {
        const lookup = vi.fn(async () => null);
        const auth = mocks.routeConfig.auth;
        await requireUserWithRole({
            req: new Request("http://localhost/api/getFilteredConfigs"),
            allowedSystemRoles: auth.systemRoles,
            allowedTenantRoles: auth.tenantRolesFrom({}),
            requiredPermissions: auth.requiredPermissions,
            configsForCategory: {},
            category: "userTenants",
            data: { tenantId: TENANT },
            checkIfItemExistsOnDb: lookup,
        });
        expect(lookup).toHaveBeenCalledWith(
            expect.objectContaining({ data: { tenantId: TENANT, userId: "u1", status: "active" } }),
        );
    });

    it("rejects a caller without a membership (handler 403)", async () => {
        const { getRequestContext } = await import("@moix197/next-server");
        vi.mocked(getRequestContext).mockReturnValue({ userTenant: null } as never);
        const handler = mocks.handler as () => Promise<unknown>;
        await expect(handler()).rejects.toThrow("errors.userTenantNotFound");
    });
});
