import { describe, it, expect, vi } from "vitest";

const registry = {
    system: {
        owner: { permissions: ["*"], globalVisibility: ["*"] },
        user: { permissions: ["plans:read"] },
    },
    weddings: {
        videographer: { permissions: ["tasks:read"] },
        lead: { inherits: ["videographer"], permissions: [], globalVisibility: [] },
    },
};

vi.mock("@moix197/auth/config", () => ({
    getAuthConfig: () => ({ checkIfItemExistsOnDb: null, industryRoleRegistry: registry }),
    getIndustryRoleRegistry: () => registry,
}));

import { roleHasAnyGlobalVisibility } from "../roleHelpers";

describe("roleHasAnyGlobalVisibility", () => {
    it("is true for a role with global visibility", () => {
        expect(roleHasAnyGlobalVisibility("owner", "system")).toBe(true);
    });

    // Regression: a role without `globalVisibility` returned `undefined`
    // (declared boolean), which leaked into VisibilityContext.isTenantOwner.
    it("is strictly false for a role without globalVisibility", () => {
        expect(roleHasAnyGlobalVisibility("videographer", "weddings")).toBe(false);
    });

    it("is strictly false when the tenant role lacks it and the system role does too", () => {
        expect(roleHasAnyGlobalVisibility("videographer", "weddings", "user")).toBe(false);
    });

    it("is false for an empty globalVisibility list", () => {
        expect(roleHasAnyGlobalVisibility("lead", "weddings")).toBe(false);
    });

    it("falls back to the system role", () => {
        expect(roleHasAnyGlobalVisibility("videographer", "weddings", "owner")).toBe(true);
    });

    it("is false without a role", () => {
        expect(roleHasAnyGlobalVisibility(undefined, "system")).toBe(false);
    });
});
