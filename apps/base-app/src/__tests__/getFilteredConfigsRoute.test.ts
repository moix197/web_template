import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthConfig, RequestContext, RouteConfig } from "@moix197/next-server";

const mocks = vi.hoisted(() => ({
    routeConfig: {} as RouteConfig,
    handler: null as unknown,
    checkIfItemExistsOnDb: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { GET: () => unknown }, config: RouteConfig) => {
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
import { brand } from "@moix197/product";
import { DEFAULT_BRANDING } from "../industries/_core/branding";
import { requireUserWithRole } from "@moix197/web_auth/src/server/guard";
import type { AuthenticatedUserTenant } from "@moix197/web_auth/src/types";
import { makeItemLookup } from "@moix197/web_auth/src/__tests__/lookupMocks";

function routeAuth(): AuthConfig {
    const { auth } = mocks.routeConfig;
    if (!auth) throw new Error("route registered without auth");
    return auth;
}

function makeCtx(searchParams = new URLSearchParams()): RequestContext {
    return {
        requestId: "req-1",
        method: "GET",
        req: new Request("http://localhost/api/getFilteredConfigs"),
        body: null,
        searchParams,
        startedAt: 0,
        state: new Map(),
    };
}

function tenantRoles(): string[] {
    const { tenantRolesFrom } = routeAuth();
    if (!tenantRolesFrom) throw new Error("route has no tenantRolesFrom");
    return tenantRolesFrom(makeCtx());
}

const resolveTenantId = (slug: string | null) => {
    const { tenantIdFrom } = routeAuth();
    if (typeof tenantIdFrom !== "function") throw new Error("route has no tenantIdFrom resolver");
    return tenantIdFrom(makeCtx(new URLSearchParams(slug ? { tenantSlug: slug } : {})));
};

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
// e.g. a role limited to its own work lacks.
describe("GET /api/getFilteredConfigs auth gate", () => {
    const TENANT = "64b000000000000000000001";

    function runGate(membership: AuthenticatedUserTenant | null) {
        const auth = routeAuth();
        return requireUserWithRole({
            req: new Request("http://localhost/api/getFilteredConfigs"),
            allowedSystemRoles: auth.systemRoles,
            allowedTenantRoles: tenantRoles(),
            requiredPermissions: auth.requiredPermissions,
            configsForCategory: {},
            category: "userTenants",
            data: { tenantId: TENANT },
            checkIfItemExistsOnDb: makeItemLookup(async () => membership),
        });
    }

    it("does not require a tenant-wide userTenants:read", () => {
        expect(routeAuth().requiredPermissions).toEqual([]);
        expect(routeAuth().permissionsFrom).toBeUndefined();
    });

    it.each([
        ["workshop", "technician"],
        ["workshop", "guest"],
        ["kiosk", "cashier"],
        ["kiosk", "viewer"],
    ])("admits an active %s/%s member", async (industry, role) => {
        const membership = { _id: "ut1", userId: "64b000000000000000000002", role, tenantId: { _id: TENANT, industry } };
        await expect(runGate(membership)).resolves.toEqual(
            expect.objectContaining({ userTenant: membership }),
        );
    });

    it("looks up only an active membership of the requested tenant, and refuses without one", async () => {
        const lookup = vi.fn(async () => null);
        const auth = routeAuth();
        const gate = requireUserWithRole({
            req: new Request("http://localhost/api/getFilteredConfigs"),
            allowedSystemRoles: auth.systemRoles,
            allowedTenantRoles: tenantRoles(),
            requiredPermissions: auth.requiredPermissions,
            configsForCategory: {},
            category: "userTenants",
            data: { tenantId: TENANT },
            checkIfItemExistsOnDb: lookup,
        });
        await expect(gate).rejects.toMatchObject({ statusCode: 403, code: "forbidden" });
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

describe("GET /api/getFilteredConfigs branding", () => {
    async function callHandler(userTenant: unknown): Promise<unknown> {
        const { getRequestContext } = await import("@moix197/next-server");
        vi.mocked(getRequestContext).mockReturnValue({ userTenant } as never);
        return (mocks.handler as () => Promise<unknown>)();
    }

    it("returns the default branding for an industry without branding", async () => {
        const result = await callHandler({ role: "owner", tenantId: { industry: "workshop" } });
        expect(result).toEqual(
            expect.objectContaining({ value: expect.objectContaining({ branding: DEFAULT_BRANDING }) }),
        );
        expect((result as { value: { branding: unknown } }).value.branding).toEqual({ appName: brand.name });
    });

    it("refuses a non-member without any branding in the error", async () => {
        const failure = await callHandler(null).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(Error);
        expect(JSON.stringify({ message: (failure as Error).message, params: (failure as { params?: unknown }).params })).not.toContain("branding");
    });
});
