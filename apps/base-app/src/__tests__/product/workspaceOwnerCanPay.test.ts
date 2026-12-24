import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The app's own industries, without the example app of core's tests
vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");

// The real wedding owner (rights listed one by one) and gym owner on both plan
// routes. Both plan routes asked for system role "owner", which only the platform
// operator has, so the owner of a paused workspace was refused when paying.
// Runs each route's real auth config through the real guard and role registry.

const TENANT = "64b000000000000000000001";
const OTHER_TENANT = "64b000000000000000000002";

type RouteAuth = {
    action: string;
    systemRoles: string[];
    requiredPermissions: string[];
    tenantIdFrom: (ctx: { body: unknown }) => string | undefined;
};

const m = vi.hoisted(() => ({ auth: [] as unknown[], sessionRole: "user" }));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: unknown }, config: { auth: unknown }) => {
        m.auth.push(config.auth);
        return handlers.POST;
    },
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({ getRequestContext: vi.fn(), UserFacingError: class extends Error {} }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/config/configs", () => ({ getConfigByCategory: () => ({}) }));
vi.mock("@moix197/db/server", () => ({}));
vi.mock("@moix197/payments/server", () => ({}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/web_auth/src/server/sessionUser", () => ({
    getVerifiedSessionUser: vi.fn(async () => ({ id: "64b0000000000000000000aa", role: m.sessionRole })),
}));

import "../../app/api/payments/subscription/route";
import "../../app/api/subscriptions/cancel-scheduled/route";
import { requireUserWithRole } from "@moix197/web_auth/src/server/guard";
import { setAuthConfig } from "@moix197/auth/config";
import { industryRoleRegistry } from "@/data/roles/registry";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

const ROUTES = [
    ["payments/subscription", 0],
    ["subscriptions/cancel-scheduled", 1],
] as const;

/** The caller is `role` in TENANT (paused, trial over) and nothing elsewhere. */
function authorize(route: number, role: string, industry: string, activeTenantId: string) {
    const auth = m.auth[route] as RouteAuth;
    const membership = {
        _id: "64b0000000000000000000bb",
        role,
        status: "active",
        tenantId: { _id: TENANT, industry, status: "paused" },
    };
    return requireUserWithRole({
        req: new Request("http://localhost/api/x", { method: "POST" }),
        allowedSystemRoles: auth.systemRoles,
        requiredPermissions: auth.requiredPermissions,
        action: auth.action,
        configsForCategory: {},
        category: "userTenants",
        data: { tenantId: auth.tenantIdFrom({ body: { activeTenant: { _id: activeTenantId } } }) },
        checkIfItemExistsOnDb: vi.fn(async ({ data }: { data: { tenantId?: string } }) =>
            data.tenantId === TENANT ? membership : null),
    } as Parameters<typeof requireUserWithRole>[0]);
}

beforeEach(() => {
    m.sessionRole = "user";
    vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe.each(ROUTES)("%s", (_name, route) => {
    it.each(["weddings", "gyms"])("lets an ordinary owner of a paused %s workspace through", async (industry) => {
        const result = await authorize(route, "owner", industry, TENANT);
        expect(String(result.userTenant?.tenantId?._id)).toBe(TENANT);
    });

    it.each([
        ["weddings", "videographer"],
        ["gyms", "trainer"],
    ])("still refuses a %s %s", async (industry, role) => {
        await expect(authorize(route, role, industry, TENANT)).rejects.toThrow();
    });

    it("still refuses an owner acting on a workspace they do not belong to", async () => {
        await expect(authorize(route, "owner", "weddings", OTHER_TENANT)).rejects.toThrow();
    });

    it("still refuses a banned user", async () => {
        m.sessionRole = "banned";
        await expect(authorize(route, "owner", "weddings", TENANT)).rejects.toThrow();
    });
});
