import { describe, it, expect } from "vitest";
import { resolveCheckoutParent, isCheckoutParentModel } from "../helpers/checkoutParent";

const PLAN = "64b0000000000000000000a1";
const OTHER = "64b0000000000000000000a2";

describe("resolveCheckoutParent", () => {
    it("defaults to the plan being charged", () => {
        expect(resolveCheckoutParent({ planId: PLAN })).toEqual({
            parentModel: "Plan",
            parentId: PLAN,
            category: "plans",
        });
    });

    it("accepts an allowlisted tenant record", () => {
        expect(resolveCheckoutParent({ planId: PLAN, parentModel: "Project", parentId: OTHER })).toEqual({
            parentModel: "Project",
            parentId: OTHER,
            category: "projects",
        });
    });

    it.each([
        ["Subscription", OTHER],
        ["Tenant", OTHER],
        ["__proto__", OTHER],
        ["constructor", OTHER],
        [{ $ne: null }, OTHER],
    ])("rejects parentModel %s", (parentModel, parentId) => {
        expect(resolveCheckoutParent({ planId: PLAN, parentModel, parentId })).toBeNull();
    });

    it("rejects a non-ObjectId parentId", () => {
        expect(resolveCheckoutParent({ planId: PLAN, parentModel: "Project", parentId: { $gt: "" } })).toBeNull();
        expect(resolveCheckoutParent({ planId: PLAN, parentModel: "Project" })).toBeNull();
    });

    it("rejects a Plan parent that is not the plan being charged", () => {
        expect(resolveCheckoutParent({ planId: PLAN, parentModel: "Plan", parentId: OTHER })).toBeNull();
    });

    it("accepts the app's own kinds, for that app only", () => {
        const visit = { planId: PLAN, parentModel: "Visit", parentId: OTHER };
        expect(resolveCheckoutParent({ ...visit, appParents: { Visit: "visits" } })).toEqual({ parentModel: "Visit", parentId: OTHER, category: "visits" });
        expect(resolveCheckoutParent(visit)).toBeNull();
    });

    it("an app cannot open platform billing or replace core's kinds", () => {
        const appParents = { Tenant: "tenants", Subscription: "subscriptions", Plan: "visits" };
        for (const parentModel of ["Tenant", "Subscription"]) {
            expect(resolveCheckoutParent({ planId: PLAN, parentModel, parentId: OTHER, appParents })).toBeNull();
        }
        expect(resolveCheckoutParent({ planId: PLAN, appParents })?.category).toBe("plans");
        expect(isCheckoutParentModel("toString", appParents)).toBe(false);
    });

    it("isCheckoutParentModel ignores prototype keys", () => {
        expect(isCheckoutParentModel("toString")).toBe(false);
        expect(isCheckoutParentModel("Plan")).toBe(true);
    });
});
