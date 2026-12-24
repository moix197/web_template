import { describe, it, expect, vi } from "vitest";

// The app's own industries, without the example app of core's tests
vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");
import { setAuthConfig } from "@moix197/auth/config";
import { buildDataScopeFilter } from "@moix197/helpers/src/dataScopeHelpers";
import { prepareVisibilityContext } from "@moix197/helpers/src/visibilitySystem";
import { getConfigByCategory } from "@/data/config/configs";
import { industryRoleRegistry } from "@/data/roles/registry";

// Which wedding and gym roles see every row, and which only their own. The rules
// themselves are in core's `globalVisibilityPerCategory.test.ts`.

const TENANT = "64b000000000000000000001";
const ME = "64b0000000000000000000aa";
const USER_TOKEN = { id: "64b0000000000000000000dd", role: "user" };

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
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
    it.each(["gyms", "weddings"])("%s owner: no per-user filter on workspace lists", (industry) => {
        for (const category of ["invites", "invoices", "subscriptions", "contacts"]) {
            expect(scopeOf(category, "owner", industry), category).toEqual({});
        }
    });

    it.each(["powerAdmin", "admin"])("weddings %s keeps seeing every category", (role) => {
        expect(scopeOf("contacts", role, "weddings")).toEqual({});
        expect(seesAll("projects", role)).toBe(true);
        expect(seesAll("weddings", role)).toBe(true);
    });

    it.each(["gyms", "weddings"])("%s owner: other members' preferences, presets and notifications stay private", (industry) => {
        expect(scopeOf("userPreferences", "owner", industry)).toEqual({ userTenantId: ME });
        expect(scopeOf("filterPresets", "owner", industry)).toEqual({ userTenantId: ME });
        expect(Object.values(scopeOf("notifications", "owner", industry))).toEqual([ME]);
    });

    it.each([["gyms", "trainer"], ["gyms", "viewer"], ["weddings", "videographer"], ["weddings", "editor"], ["weddings", "projectDirector"]])(
        "%s %s stays limited to their own rows",
        (industry, role) => {
            expect(scopeOf("contacts", role, industry)).toEqual({ userTenantId: ME });
        },
    );
});
