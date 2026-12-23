import { describe, it, expect, vi } from "vitest";

const registry = {
    system: {
        owner: { permissions: ["*"], globalVisibility: ["*"] },
        user: { permissions: ["plans:read"] },
    },
    weddings: {
        videographer: { permissions: ["tasks:read"] },
        lead: { inherits: ["videographer"], permissions: [], globalVisibility: [] },
        manager: { permissions: [], globalVisibility: ["projects"] },
        seniorManager: { inherits: ["manager"], permissions: [] },
        owner: { permissions: ["*"] },
    },
};

vi.mock("@moix197/auth/config", () => ({
    getAuthConfig: () => ({ checkIfItemExistsOnDb: null, industryRoleRegistry: registry }),
    getIndustryRoleRegistry: () => registry,
}));

import { roleHasGlobalVisibilityForCategory } from "../roleHelpers";

describe("roleHasGlobalVisibilityForCategory", () => {
    it("is true for every category with the wildcard", () => {
        expect(roleHasGlobalVisibilityForCategory("owner", "system", "tasks")).toBe(true);
    });

    // Regression: the read and write filters only asked whether the list was non-empty.
    it("is true only for the listed categories", () => {
        expect(roleHasGlobalVisibilityForCategory("manager", "weddings", "projects")).toBe(true);
        expect(roleHasGlobalVisibilityForCategory("manager", "weddings", "contacts")).toBe(false);
    });

    it("inherits the parent's list", () => {
        expect(roleHasGlobalVisibilityForCategory("seniorManager", "weddings", "projects")).toBe(true);
        expect(roleHasGlobalVisibilityForCategory("seniorManager", "weddings", "contacts")).toBe(false);
    });

    it("is strictly false for a role without globalVisibility", () => {
        expect(roleHasGlobalVisibilityForCategory("videographer", "weddings", "tasks")).toBe(false);
    });

    // Must be `false`, not `undefined`: it becomes VisibilityContext.isTenantOwner.
    it("is strictly false when the tenant role lacks it and the system role does too", () => {
        expect(roleHasGlobalVisibilityForCategory("videographer", "weddings", "tasks", "user")).toBe(false);
    });

    it("is false for an empty globalVisibility list", () => {
        expect(roleHasGlobalVisibilityForCategory("lead", "weddings", "tasks")).toBe(false);
    });

    it("falls back to the system role", () => {
        expect(roleHasGlobalVisibilityForCategory("videographer", "weddings", "tasks", "owner")).toBe(true);
    });

    // Regression: both roles are keyed "owner", so the second lookup was skipped as already seen.
    it("falls back to the system role when it has the same key as the tenant role", () => {
        expect(roleHasGlobalVisibilityForCategory("owner", "weddings", "tasks", "owner")).toBe(true);
    });

    it("is false without a role", () => {
        expect(roleHasGlobalVisibilityForCategory(undefined, "system", "tasks")).toBe(false);
    });
});
