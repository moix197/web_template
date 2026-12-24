import { describe, it, expect, vi } from "vitest";

// roleHelpers pulls the auth config registry; stub the one check we need.
vi.mock("../roleHelpers", () => ({
    roleHasGlobalVisibilityForCategory: vi.fn((role: string) => role === "owner"),
}));

import { buildDataScopeFilter, type DataScopeUserTenant } from "../dataScopeHelpers";

const TENANT = "64b000000000000000000001";
const ME = "64b0000000000000000000aa";

function makeUserTenant(overrides: Partial<DataScopeUserTenant> = {}): DataScopeUserTenant {
    return { _id: ME, role: "user", tenantId: { _id: TENANT, industry: "workshop" }, ...overrides };
}

describe("buildDataScopeFilter", () => {
    it("forces the caller's userTenantId on default-scoped categories", () => {
        const filter = buildDataScopeFilter("contacts", { data: {} }, makeUserTenant(), {}, { userTenantId: "other" });
        expect(filter).toEqual({ userTenantId: ME });
    });

    it("uses scopeField for userOnly categories even for owners", () => {
        const cfg = { data: { scope: "userOnly", scopeField: "recipientId" } };
        const filter = buildDataScopeFilter("contacts", cfg, makeUserTenant({ role: "owner" }), {}, { _id: "x" });
        expect(filter).toEqual({ _id: "x", recipientId: ME });
    });

    it("leaves tenant-wide categories unchanged", () => {
        const filter = buildDataScopeFilter("contacts", { data: { scope: "all" } }, makeUserTenant(), {}, { a: 1 });
        expect(filter).toEqual({ a: 1 });
    });

    // Regression: used to return {} (match everything) when the membership was missing.
    it("throws instead of returning an unscoped filter when userTenant._id is missing", () => {
        expect(() =>
            buildDataScopeFilter("contacts", { data: { scope: "userOnly" } }, makeUserTenant({ _id: undefined }), {}, { _id: "x" }),
        ).toThrow();
        expect(() => buildDataScopeFilter("contacts", { data: {} }, null, {}, {})).toThrow();
    });
});
