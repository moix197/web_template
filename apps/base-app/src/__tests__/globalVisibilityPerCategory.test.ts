import { describe, it, expect } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import { buildDataScopeFilter } from "@moix197/helpers/src/dataScopeHelpers";
import { prepareVisibilityContext } from "@moix197/helpers/src/visibilitySystem";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { getConfigByCategory } from "@/data/config/configs";
import { industryRoleRegistry } from "@/data/roles/registry";
import { buildStandardRoles } from "@/data/roles/standardRoles";

// Row visibility of the shipped roles, with the real registry and configs:
// `globalVisibility` counts per category, and owners see their whole workspace.

const TENANT = "64b000000000000000000001";
const ME = "64b0000000000000000000aa";
const ITEM = "64b0000000000000000000cc";
const USER_TOKEN = { id: "64b0000000000000000000dd", role: "user" };

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry: {
        ...industryRoleRegistry,
        poc: buildStandardRoles(["orders"]),
        weddings: {
            ...industryRoleRegistry.weddings,
            // The README's example role.
            projectManager: {
                key: "projectManager",
                label: "PM",
                rank: 40,
                permissions: ["projects:*", "tasks:*", "contacts:*"],
                globalVisibility: ["projects"],
            },
        },
    },
    secret: "",
});

const member = (role: string, industry: string) => ({ _id: ME, role, tenantId: { _id: TENANT, industry } });

function scopeOf(category: string, role: string, industry: string) {
    return buildDataScopeFilter(category, getConfigByCategory(industry)[category], member(role, industry), USER_TOKEN, {});
}

function seesAll(category: string, role: string) {
    const { visibilityContext } = prepareVisibilityContext(
        category,
        getConfigByCategory("weddings")[category] as Parameters<typeof prepareVisibilityContext>[1],
        member(role, "weddings"),
        USER_TOKEN,
    );
    return visibilityContext?.isTenantOwner;
}

describe("owners see their whole workspace", () => {
    it.each(["gyms", "poc", "weddings"])("%s owner: no per-user filter on workspace lists", (industry) => {
        for (const category of ["invites", "invoices", "subscriptions", "contacts"]) {
            expect(scopeOf(category, "owner", industry), category).toEqual({});
        }
    });

    it.each(["powerAdmin", "admin"])("weddings %s keeps seeing every category", (role) => {
        expect(scopeOf("contacts", role, "weddings")).toEqual({});
        expect(seesAll("projects", role)).toBe(true);
        expect(seesAll("weddings", role)).toBe(true);
    });

    it.each(["gyms", "poc", "weddings"])("%s owner: other members' preferences, presets and notifications stay private", (industry) => {
        expect(scopeOf("userPreferences", "owner", industry)).toEqual({ userTenantId: ME });
        expect(scopeOf("filterPresets", "owner", industry)).toEqual({ userTenantId: ME });
        expect(Object.values(scopeOf("notifications", "owner", industry))).toEqual([ME]);
    });

    it.each([["gyms", "trainer"], ["poc", "member"], ["poc", "viewer"], ["weddings", "videographer"]])(
        "%s %s stays limited to their own rows",
        (industry, role) => {
            expect(scopeOf("contacts", role, industry)).toEqual({ userTenantId: ME });
        },
    );
});

describe('a role with globalVisibility: ["projects"]', () => {
    it("sees all projects but only its own rows elsewhere", () => {
        expect(seesAll("projects", "projectManager")).toBe(true);
        expect(seesAll("tasks", "projectManager")).toBe(false);
        expect(seesAll("comments", "projectManager")).toBe(false);
        expect(scopeOf("contacts", "projectManager", "weddings")).toEqual({ userTenantId: ME });
    });

    it("bypasses the membership check for updates on projects only", async () => {
        const memberships = { findOne: async () => null };
        const check = (category: string) => checkUpdatePermission({
            userId: ME,
            category,
            itemId: ITEM,
            tenantId: TENANT,
            models: { memberships } as unknown as Parameters<typeof checkUpdatePermission>[0]["models"],
            item: { _id: ITEM, tenantId: TENANT, createdBy: "64b0000000000000000000ee" },
            userRole: "projectManager",
            industry: "weddings",
        });
        expect(await check("projects")).toBe(true);
        expect(await check("tasks")).toBe(false);
    });
});
