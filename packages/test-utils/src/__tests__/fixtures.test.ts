import { describe, expect, it, beforeEach } from "vitest";
import mongoose from "mongoose";
import {
    LifecycleStatusValues,
    MembershipStatusValues,
} from "@moix197/helpers";
import {
    makeTenant,
    makeUserTenant,
    deepMerge,
    __resetTenantCounter,
} from "../fixtures";

describe("fixtures/makeTenant", () => {
    beforeEach(() => {
        __resetTenantCounter();
    });

    it("returns a valid active tenant by default", () => {
        const t = makeTenant();
        expect(t._id).toMatch(/^[a-f0-9]{24}$/);
        expect(t.status).toBe("active");
        expect(t.industry).toBe("weddings");
        expect(t.slug).toBe("test-tenant-1");
    });

    it("uses a status value sourced from @moix197/helpers", () => {
        const t = makeTenant();
        // Sanity check that the default status is actually part of the
        // canonical LifecycleStatus tuple — if the enum ever drops
        // "active", this assertion breaks on purpose.
        expect(LifecycleStatusValues).toContain(t.status);
    });

    it("generates unique ids + slugs across calls", () => {
        const a = makeTenant();
        const b = makeTenant();
        expect(a._id).not.toBe(b._id);
        expect(a.slug).not.toBe(b.slug);
    });

    it("applies overrides (shallow)", () => {
        const t = makeTenant({ status: "paused", slug: "custom" });
        expect(t.status).toBe("paused");
        expect(t.slug).toBe("custom");
        expect(t.industry).toBe("weddings"); // default preserved
    });

    it("produces a mongoose-castable _id", () => {
        const t = makeTenant();
        expect(() => new mongoose.Types.ObjectId(t._id)).not.toThrow();
    });
});

describe("fixtures/makeUserTenant", () => {
    it("returns a valid owner membership by default", () => {
        const m = makeUserTenant();
        expect(m._id).toMatch(/^[a-f0-9]{24}$/);
        expect(m.tenantId).toMatch(/^[a-f0-9]{24}$/);
        expect(m.userId).toMatch(/^[a-f0-9]{24}$/);
        expect(m.role).toBe("owner");
        expect(m.status).toBe("active");
    });

    it("uses a status value sourced from @moix197/helpers", () => {
        const m = makeUserTenant();
        expect(MembershipStatusValues).toContain(m.status);
    });

    it("always includes tenantId by default", () => {
        // CLAUDE.md invariant — every tenant-scoped record needs tenantId
        const m = makeUserTenant();
        expect(m.tenantId).toBeTruthy();
    });

    it("accepts an explicit tenantId via overrides", () => {
        const tenant = makeTenant();
        const m = makeUserTenant({ tenantId: tenant._id });
        expect(m.tenantId).toBe(tenant._id);
    });

    it("applies overrides without dropping defaults", () => {
        const m = makeUserTenant({ role: "user" });
        expect(m.role).toBe("user");
        expect(m.status).toBe("active"); // default preserved
    });

    it("_id and tenantId are distinct by default", () => {
        const m = makeUserTenant();
        expect(m._id).not.toBe(m.tenantId);
    });
});

describe("fixtures/deepMerge", () => {
    it("returns a fresh copy of base when no override is given", () => {
        const base = { a: 1, b: 2 };
        const out = deepMerge(base);
        expect(out).toEqual(base);
        expect(out).not.toBe(base);
    });

    it("shallow-replaces scalar fields", () => {
        const out = deepMerge({ a: 1, b: 2 }, { b: 9 });
        expect(out).toEqual({ a: 1, b: 9 });
    });

    it("recursively merges nested plain objects", () => {
        const out = deepMerge(
            { nested: { x: 1, y: 2 }, flat: "keep" },
            { nested: { y: 99 } },
        );
        expect(out).toEqual({ nested: { x: 1, y: 99 }, flat: "keep" });
    });

    it("replaces arrays wholesale rather than concatenating", () => {
        const out = deepMerge(
            { tags: ["a", "b"] as string[] },
            { tags: ["c"] },
        );
        expect(out.tags).toEqual(["c"]);
    });

    it("ignores undefined override values", () => {
        const out = deepMerge({ a: 1, b: 2 }, { b: undefined });
        expect(out.b).toBe(2);
    });
});
