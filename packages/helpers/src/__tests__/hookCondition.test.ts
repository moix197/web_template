import { describe, it, expect } from "vitest";
import { isHookConditionMet, isHookValueEmpty } from "../hookCondition";

describe("isHookConditionMet", () => {
    const item = { tenantId: "64b000000000000000000001", status: "active", tags: [], note: "" };

    it("equals compares with ===, including null", () => {
        expect(isHookConditionMet({ path: "status", equals: "active" }, item)).toBe(true);
        expect(isHookConditionMet({ path: "status", equals: "paused" }, item)).toBe(false);
        expect(isHookConditionMet({ path: "x", equals: null }, { x: null })).toBe(true);
    });

    it("exists treats undefined, null, '' and [] as empty", () => {
        expect(isHookConditionMet({ path: "status", exists: true }, item)).toBe(true);
        expect(isHookConditionMet({ path: "tags", exists: true }, item)).toBe(false);
        expect(isHookConditionMet({ path: "note", exists: false }, item)).toBe(true);
        expect(isHookConditionMet({ path: "missing", exists: false }, item)).toBe(true);
    });

    it("reads the fallback source when the values lack the path", () => {
        expect(isHookConditionMet({ path: "userTenant.role", equals: "owner" }, item, { userTenant: { role: "owner" } })).toBe(true);
    });

    it("in is met when the value strictly equals one entry", () => {
        expect(isHookConditionMet({ path: "industry", in: ["pocA"] }, { industry: "pocA" })).toBe(true);
        expect(isHookConditionMet({ path: "industry", in: ["pocA"] }, { industry: "weddings" })).toBe(false);
        expect(isHookConditionMet({ path: "n", in: ["1"] }, { n: 1 })).toBe(false);
        expect(isHookConditionMet({ path: "missing", in: ["pocA"] }, {})).toBe(false);
    });

    it("in with an empty list is never met", () => {
        expect(isHookConditionMet({ path: "industry", in: [] }, { industry: "pocA" })).toBe(false);
        expect(isHookConditionMet({ path: "industry", in: [] }, {})).toBe(false);
    });

    it("in reads the fallback source when the values lack the path", () => {
        expect(isHookConditionMet({ path: "userTenant.role", in: ["owner", "admin"] }, {}, { userTenant: { role: "admin" } })).toBe(true);
    });

    it("isHookValueEmpty keeps 0 and false as values", () => {
        expect(isHookValueEmpty(0)).toBe(false);
        expect(isHookValueEmpty(false)).toBe(false);
    });
});
