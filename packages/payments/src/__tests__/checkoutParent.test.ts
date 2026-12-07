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

    it("isCheckoutParentModel ignores prototype keys", () => {
        expect(isCheckoutParentModel("toString")).toBe(false);
        expect(isCheckoutParentModel("Plan")).toBe(true);
    });
});
