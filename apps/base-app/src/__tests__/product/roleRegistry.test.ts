/** The wedding and gym roles (rules for every role: core's `roleRegistry.test.ts`). */
import { describe, expect, it, vi } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { expandPermissions, hasAll } from "@moix197/web_auth/src/server/helpers";
import { realtimeTenantRoles } from "@moix197/web_auth/src/server/realtimeSessions";
import aiEmailDrafts from "@/data/config/aiEmailDrafts";
import { reservedRoleNames } from "@/data/roles/productRoles";
import { industryRoleRegistry } from "@/data/roles/registry";

// The app's own industries only, without the example app of core's tests
vi.mock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings: {} }));
vi.mock("@moix197/product/server", () => ({ serverSettings: {} }));

setAuthConfig({ checkIfItemExistsOnDb: null, basicModels: null, basicConfigs: null, industryRoleRegistry, secret: "" });

const weddings = industryRoleRegistry.weddings;

describe("wedding and gym roles", () => {
    it("the role sets are core's system one, weddings and gyms", () => {
        expect(Object.keys(industryRoleRegistry)).toEqual(["system", "weddings", "gyms"]);
    });

    it("editor holds read-only access to tenants and memberships", () => {
        const perms = weddings!.editor!.permissions;
        expect(perms).toEqual(expect.arrayContaining(["tenants:read", "userTenants:read"]));
        expect(perms.filter((p) => /^(tenants|userTenants):(?!read$)/.test(p))).toEqual([]);
    });

    it("admin manages members but cannot delete the tenant", () => {
        const perms = weddings!.admin!.permissions;
        expect(perms).not.toContain("tenants:*");
        expect(perms).not.toContain("tenants:delete");
        expect(perms).not.toContain("userTenants:*");
        expect(perms).toEqual(
            expect.arrayContaining(["userTenants:read", "userTenants:update", "userTenants:delete"]),
        );
    });

    it("ranks admin below owner and powerAdmin", () => {
        expect(weddings!.admin!.rank).toBeLessThan(weddings!.powerAdmin!.rank);
        expect(weddings!.powerAdmin!.rank).toBeLessThan(weddings!.owner!.rank);
    });

    // Regression: only "owner" and "videographer" were admitted to live updates.
    it("live updates admit every role with rights, and not guest", () => {
        const admitted = realtimeTenantRoles();
        for (const role of ["owner", "admin", "powerAdmin", "projectLead", "videographer", "trainer"]) expect(admitted).toContain(role);
        expect(admitted).not.toContain("guest");
    });
});

it("a role the app adds cannot take one of their names", () => {
    const reserved = reservedRoleNames(industryRoleRegistry);
    for (const name of ["projectdirector", "projectlead", "videographer", "editor", "guest", "trainer", "subscriber"]) expect(reserved).toContain(name);
});

describe("aiEmailDrafts", () => {
    const passesUpdateGate = (industry: string, role: string) => hasAll(expandPermissions(industry, role), ["aiEmailDrafts:update"]);
    const MAY_UPDATE = [["weddings", "owner"], ["weddings", "powerAdmin"], ["weddings", "admin"], ["gyms", "owner"], ["gyms", "admin"]] as const;

    it("only owner/admin roles can update drafts", () => {
        const roles = Object.entries(industryRoleRegistry).flatMap(([industry, set]) =>
            Object.keys(set).filter((role) => passesUpdateGate(industry, role)).map((role) => [industry, role]));
        expect(roles).toEqual(MAY_UPDATE);
    });

    it.each(MAY_UPDATE)("%s %s may update only editedReply and status", (industry, role) => {
        const allowed = allowedFieldsForAction(aiEmailDrafts, "update", { tenantRole: role }, { categoryName: "aiEmailDrafts", industry, tenantRoleKey: role });
        expect([...allowed].sort()).toEqual(["editedReply", "status"]);
    });
});
