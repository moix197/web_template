import { describe, it, expect } from "vitest";
import { assertTenantActive } from "../tenantGuard";
import type { UserTenantContext } from "../types/authContext";

const TENANT = "64b000000000000000000001";

function member(tenantId: unknown): UserTenantContext {
    return { _id: "64b0000000000000000000aa", role: "owner", tenantId } as UserTenantContext;
}

describe("assertTenantActive", () => {
    it.each(["active", "inactive"])("lets a populated %s tenant write", (status) => {
        expect(() => assertTenantActive(member({ _id: TENANT, industry: "weddings", status }), "tasks", [])).not.toThrow();
    });

    it("blocks a paused (read-only) tenant", () => {
        expect(() => assertTenantActive(member({ _id: TENANT, industry: "weddings", status: "paused" }), "tasks", [])).toThrow(/currently frozen/);
    });

    // Fail closed: an unpopulated or missing tenant can't prove it is writable.
    it.each([
        ["no membership", null],
        ["an unpopulated tenant id", member(TENANT)],
        ["a tenant without a status", member({ _id: TENANT, industry: "weddings" })],
        ["no tenant", member(undefined)],
    ])("blocks %s", (_label, userTenant) => {
        expect(() => assertTenantActive(userTenant, "tasks", [])).toThrow(/could not be verified/);
    });

    it("skipped categories pass without a membership check", () => {
        expect(() => assertTenantActive(null, "userTenants", ["userTenants"])).not.toThrow();
    });
});
