import { describe, it, expect, vi, beforeEach } from "vitest";

const TENANT = "64b000000000000000000001";
const MEMBER = "64b0000000000000000000b1";
const USER = "64b0000000000000000000a1";

const m = vi.hoisted(() => ({ ctx: {} as Record<string, unknown>, routeConfig: undefined as unknown }));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: Record<string, () => unknown>, routeConfig: unknown) => {
        m.routeConfig = routeConfig;
        return handlers.GET;
    },
}));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => m.ctx,
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));

import { GET } from "../app/api/getUserTenantForSocket/route";
import { setAuthConfig } from "@moix197/auth/config";
import { exampleRoleRegistry as industryRoleRegistry } from "./exampleApp/roles";
import { buildStandardRoles } from "@/data/roles/standardRoles";
import { REALTIME_SYSTEM_ROLES, realtimeTenantRoles } from "@moix197/web_auth/src/server/realtimeSessions";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry: { ...industryRoleRegistry, poc: buildStandardRoles(["orders"]) },
    secret: "",
});

const run = () => (GET as unknown as () => Promise<unknown>)();

function setContext(tenantId: unknown, { systemRole = "user", tenantRole = "owner" } = {}) {
    m.ctx = {
        userToken: { id: USER, role: systemRole },
        userTenant: { _id: MEMBER, tenantId, status: "active", role: tenantRole },
        searchParams: new URLSearchParams({ tenantId: TENANT }),
    };
}

describe("/api/getUserTenantForSocket", () => {
    beforeEach(() => setContext({ _id: TENANT, industry: "workshop" }));

    it("returns the socket identity for an active membership", async () => {
        await expect(run()).resolves.toEqual({ result: { userTenantId: MEMBER, userId: USER, tenantId: TENANT } });
    });

    // Regression: a deleted tenant's member could re-handshake and rejoin tenant:<id>.
    it("rejects a membership whose tenant was deleted", async () => {
        setContext(null);
        await expect(run()).rejects.toThrow("errors.tenantNotFound");
    });

    it("gates the handshake with the role lists the session re-check uses", () => {
        const { auth } = m.routeConfig as { auth: { systemRoles: string[]; tenantRolesFrom: () => string[] } };
        expect(auth.systemRoles).toEqual([...REALTIME_SYSTEM_ROLES]);
        expect(auth.tenantRolesFrom()).toEqual(realtimeTenantRoles());
        expect(auth.tenantRolesFrom()).not.toHaveLength(0);
    });

    // Regression: only "owner" and "videographer" were admitted, so members and
    // admins of every other industry got no live updates.
    it.each([
        ["workshop", "admin"], ["workshop", "powerAdmin"], ["workshop", "coordinator"], ["workshop", "technician"], ["workshop", "apprentice"],
        ["kiosk", "owner"], ["kiosk", "member"], ["kiosk", "cashier"],
        ["poc", "member"], ["poc", "viewer"],
    ])("admits a %s %s", async (industry, tenantRole) => {
        setContext({ _id: TENANT, industry }, { tenantRole });
        await expect(run()).resolves.toEqual({ result: { userTenantId: MEMBER, userId: USER, tenantId: TENANT } });
    });

    it.each([
        ["tenant role", { tenantRole: "client" }],
        ["tenant role without permissions", { tenantRole: "guest" }],
        ["system role", { systemRole: "banned" }],
    ])("refuses a membership whose %s the shared admission rule rejects", async (_label, roles) => {
        setContext({ _id: TENANT, industry: "workshop" }, roles);
        await expect(run()).rejects.toThrow("errors.forbidden");
    });
});
