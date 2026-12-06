import { describe, it, expect } from "vitest";
import { buildTenantItemFilter, getMembershipTenantId } from "../routeHelpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const USER = "64b7f0c2a1b2c3d4e5f6071a";

function makeUserTenant(overrides: Record<string, unknown> = {}) {
    return { _id: "ut1", role: "owner", tenantId: { _id: TENANT, industry: "system" }, ...overrides };
}

describe("buildTenantItemFilter", () => {
    it("pins the item to the caller's tenant", () => {
        expect(buildTenantItemFilter({ category: "tasks", id: ITEM, tenantId: TENANT }))
            .toEqual({ _id: ITEM, tenantId: TENANT });
    });

    it.each([
        ["operator object", { $ne: null }],
        ["array", [ITEM]],
        ["12-byte string", "aaaaaaaaaaaa"],
        ["number", 123],
        ["undefined", undefined],
    ])("rejects a %s id", (_label, id) => {
        expect(() => buildTenantItemFilter({ category: "tasks", id, tenantId: TENANT })).toThrow();
    });

    it("rejects a missing tenant", () => {
        expect(() => buildTenantItemFilter({ category: "tasks", id: ITEM, tenantId: "" })).toThrow();
    });

    it("only allows the caller's own tenant doc", () => {
        expect(buildTenantItemFilter({ category: "tenants", id: TENANT, tenantId: TENANT }))
            .toEqual({ _id: TENANT });
        expect(() => buildTenantItemFilter({ category: "tenants", id: ITEM, tenantId: TENANT })).toThrow();
    });

    it("only allows the caller's own user doc", () => {
        expect(buildTenantItemFilter({ category: "users", id: USER, tenantId: TENANT, userId: USER }))
            .toEqual({ _id: USER });
        expect(() => buildTenantItemFilter({ category: "users", id: ITEM, tenantId: TENANT, userId: USER })).toThrow();
    });
});

describe("getMembershipTenantId", () => {
    it("reads populated and unpopulated tenantId", () => {
        expect(getMembershipTenantId(makeUserTenant())).toBe(TENANT);
        expect(getMembershipTenantId(makeUserTenant({ tenantId: TENANT }))).toBe(TENANT);
    });

    it("throws without a membership tenant", () => {
        expect(() => getMembershipTenantId(null)).toThrow();
        expect(() => getMembershipTenantId(makeUserTenant({ tenantId: undefined }))).toThrow();
    });
});
