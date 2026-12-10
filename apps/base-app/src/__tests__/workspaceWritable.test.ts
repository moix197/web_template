import { describe, it, expect, vi } from "vitest";
import type { UserTenantContext } from "@moix197/helpers";

// The read-only gate of every mutating route: only a known industry with
// `billing` off is exempt from the billing freeze. Registry: the real
// entries (weddings billing on) plus `poc_a` (billing off); `lovebooks` is legacy.

vi.mock("@/industries/registry", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/industries/registry")>();
    const { buildIndustryRegistry, defineIndustry } = await import("@/industries/_core/defineIndustry");
    const pocA = defineIndustry({
        key: "poc_a",
        label: { en: "POC A", es: "POC A" },
        visibility: "public",
        roles: "standard",
        categories: {},
        features: { billing: false },
    });
    return { ...actual, industryRegistry: buildIndustryRegistry([...actual.industryRegistry.list, pocA]) };
});

import { assertWorkspaceWritable } from "@/lib/workspaceWritable";

const TENANT_ID = "64b000000000000000000001";
const FROZEN = "This account is currently frozen. Please contact your system administrator.";
const UNVERIFIED = "Workspace status could not be verified. Please try again.";

function makeUserTenant(tenantId: unknown): UserTenantContext {
    return { _id: "64b0000000000000000000a1", role: "owner", tenantId } as UserTenantContext;
}

function makeTenant(overrides: Record<string, unknown> = {}) {
    return { _id: TENANT_ID, status: "paused", industry: "weddings", ...overrides };
}

describe("assertWorkspaceWritable", () => {
    it("lets a paused workspace of a billing-off industry write", () => {
        expect(() => assertWorkspaceWritable(makeUserTenant(makeTenant({ industry: "poc_a" })))).not.toThrow();
    });

    it("freezes a paused workspace of a billing-on industry (today's behaviour)", () => {
        expect(() => assertWorkspaceWritable(makeUserTenant(makeTenant({ industry: "weddings" })))).toThrow(FROZEN);
    });

    it.each(["lovebooks", "acme", "", null, undefined])("freezes a paused workspace of the unknown/legacy industry %j", (industry) => {
        expect(() => assertWorkspaceWritable(makeUserTenant(makeTenant({ industry })))).toThrow(FROZEN);
    });

    it("lets an active billing-on workspace write", () => {
        expect(() => assertWorkspaceWritable(makeUserTenant(makeTenant({ status: "active" })))).not.toThrow();
    });

    it("keeps the skip-category exemption of assertTenantActive", () => {
        expect(() => assertWorkspaceWritable(makeUserTenant(makeTenant()), "tenants", ["tenants"])).not.toThrow();
        expect(() => assertWorkspaceWritable(makeUserTenant(makeTenant()), "tasks", ["tenants"])).toThrow(FROZEN);
    });

    it("fails closed on an unpopulated tenant, even before the billing-off shortcut", () => {
        expect(() => assertWorkspaceWritable(makeUserTenant(TENANT_ID))).toThrow(UNVERIFIED);
        expect(() => assertWorkspaceWritable(makeUserTenant({ _id: TENANT_ID, industry: "poc_a" }))).toThrow(UNVERIFIED);
        expect(() => assertWorkspaceWritable(makeUserTenant(makeTenant({ industry: "poc_a", status: 1 })))).toThrow(UNVERIFIED);
    });

    it("fails closed without a membership", () => {
        expect(() => assertWorkspaceWritable(null)).toThrow(UNVERIFIED);
        expect(() => assertWorkspaceWritable(undefined)).toThrow(UNVERIFIED);
    });
});
