import { describe, it, expect, vi } from "vitest";

vi.mock("@moix197/helpers/src/roleHelpers", () => ({
    roleHasGlobalVisibilityForCategory: (role: string) => role === "owner",
}));

import { buildScopedItemFilter } from "../routeHelpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const ME = "64b7f0c2a1b2c3d4e5f6071b";

function makeUserTenant(overrides: Record<string, unknown> = {}) {
    return { _id: ME, role: "user", tenantId: { _id: TENANT, industry: "weddings" }, ...overrides };
}

const build = (category: string, cfgForCat: unknown, userTenant = makeUserTenant()) =>
    buildScopedItemFilter({ category, id: ITEM, cfgForCat, userTenant, userToken: { id: "u1" } });

describe("buildScopedItemFilter", () => {
    it("adds the default userTenantId scope", () => {
        expect(build("interests", { data: {} })).toEqual({ _id: ITEM, tenantId: TENANT, userTenantId: ME });
    });

    it("uses scopeField for userOnly categories, even for owners", () => {
        const cfg = { data: { scope: "userOnly", scopeField: "recipientId" } };
        expect(build("notifications", cfg, makeUserTenant({ role: "owner" })))
            .toEqual({ _id: ITEM, tenantId: TENANT, recipientId: ME });
    });

    it("keeps tenant-wide and related categories tenant-pinned only", () => {
        expect(build("tasks", { data: { scope: "all" } })).toEqual({ _id: ITEM, tenantId: TENANT });
        expect(build("comments", { data: { scope: "related" } })).toEqual({ _id: ITEM, tenantId: TENANT });
    });

    it("leaves owners unscoped on default-scoped categories", () => {
        expect(build("interests", { data: {} }, makeUserTenant({ role: "owner" })))
            .toEqual({ _id: ITEM, tenantId: TENANT });
    });

    it("does not scope tenants (pinned to the caller's own tenant)", () => {
        const filter = buildScopedItemFilter({
            category: "tenants", id: TENANT, cfgForCat: { data: {} },
            userTenant: makeUserTenant(), userToken: { id: "u1" },
        });
        expect(filter).toEqual({ _id: TENANT });
    });

    it("throws when the scoped membership has no _id", () => {
        expect(() => build("notifications", { data: { scope: "userOnly" } }, makeUserTenant({ _id: undefined })))
            .toThrow();
    });
});
