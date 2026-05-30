import { describe, it, expect } from "vitest";
import { buildCacheKey } from "../utils/cacheKeys";

describe("buildCacheKey", () => {
    it("produces deterministic key regardless of filter property order", () => {
        const a = buildCacheKey("tasks", "t1", {
            status: "active",
            priority: "high",
        });
        const b = buildCacheKey("tasks", "t1", {
            priority: "high",
            status: "active",
        });
        expect(a).toBe(b);
    });

    it("differentiates assigned variant from regular", () => {
        const regular = buildCacheKey("tasks", "t1", null);
        const assigned = buildCacheKey("tasks", "t1", null, "assigned");
        expect(regular).not.toBe(assigned);
    });

    it("handles null filters as 'none'", () => {
        const a = buildCacheKey("tasks", "t1", null);
        expect(a).toBe("tasks::t1::none");
    });

    it("treats empty object filter the same as null filter", () => {
        const a = buildCacheKey("tasks", "t1", null);
        const b = buildCacheKey("tasks", "t1", {});
        expect(a).toBe(b);
    });

    it("uses 'none' for missing tenantId", () => {
        const a = buildCacheKey("tasks", undefined, null);
        expect(a).toBe("tasks::none::none");
    });

    it("uses 'none' for empty-string tenantId", () => {
        const a = buildCacheKey("tasks", "", null);
        expect(a).toBe("tasks::none::none");
    });

    it("differentiates categories", () => {
        const a = buildCacheKey("tasks", "t1", null);
        const b = buildCacheKey("projects", "t1", null);
        expect(a).not.toBe(b);
    });

    it("differentiates tenants", () => {
        const a = buildCacheKey("tasks", "t1", null);
        const b = buildCacheKey("tasks", "t2", null);
        expect(a).not.toBe(b);
    });

    it("differentiates filter values", () => {
        const a = buildCacheKey("tasks", "t1", { status: "active" });
        const b = buildCacheKey("tasks", "t1", { status: "archived" });
        expect(a).not.toBe(b);
    });

    it("variant sits between tenantId and filter segments", () => {
        const key = buildCacheKey("tasks", "t1", { status: "active" }, "assigned");
        expect(key.startsWith("tasks::t1::assigned::")).toBe(true);
    });

    it("returns the unscoped category verbatim for system categories", () => {
        expect(buildCacheKey("system.plans", "t1", null)).toBe("system.plans");
    });

    it("ignores tenantId and filters for system categories", () => {
        const a = buildCacheKey("system.plans", "t1", { status: "active" });
        const b = buildCacheKey("system.plans", "t2", null);
        expect(a).toBe("system.plans");
        expect(b).toBe("system.plans");
        expect(a).toBe(b);
    });

    it("returns the bare system key even when a variant is provided", () => {
        const key = buildCacheKey("system.plans", "t1", null, "assigned");
        expect(key).toBe("system.plans");
    });

    it("only the `system.` prefix triggers the unscoped branch (non-system regression)", () => {
        expect(buildCacheKey("plans", "t1", null)).toBe("plans::t1::none");
        expect(buildCacheKey("systemic", "t1", null)).toBe(
            "systemic::t1::none",
        );
    });
});
