import { describe, it, expect } from "vitest";
import { vi } from "vitest";
import { ObjectId } from "mongodb";
import {
    buildTenantItemFilter,
    getMembershipTenantId,
    findTenantItem,
    buildCascadeDeleteFilter,
    resolveHookFilter,
} from "../routeHelpers";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const USER = "64b7f0c2a1b2c3d4e5f6071a";

function makeUserTenant(overrides: Record<string, unknown> = {}) {
    return { _id: "ut1", role: "owner", tenantId: { _id: TENANT, industry: "system" }, ...overrides };
}

describe("buildTenantItemFilter", () => {
    it("pins the item to the caller's tenant", () => {
        expect(buildTenantItemFilter({ category: "tasks", id: ITEM, tenantId: TENANT }))
            .toEqual({ _id: ITEM, tenantId: TENANT });
    });

    it.each([
        ["operator object", { $ne: null }],
        ["array", [ITEM]],
        ["12-byte string", "aaaaaaaaaaaa"],
        ["number", 123],
        ["undefined", undefined],
    ])("rejects a %s id", (_label, id) => {
        expect(() => buildTenantItemFilter({ category: "tasks", id, tenantId: TENANT })).toThrow();
    });

    it("rejects a missing tenant", () => {
        expect(() => buildTenantItemFilter({ category: "tasks", id: ITEM, tenantId: "" })).toThrow();
    });

    it("only allows the caller's own tenant doc", () => {
        expect(buildTenantItemFilter({ category: "tenants", id: TENANT, tenantId: TENANT }))
            .toEqual({ _id: TENANT });
        expect(() => buildTenantItemFilter({ category: "tenants", id: ITEM, tenantId: TENANT })).toThrow();
    });

    it("only allows the caller's own user doc", () => {
        expect(buildTenantItemFilter({ category: "users", id: USER, tenantId: TENANT, userId: USER }))
            .toEqual({ _id: USER });
        expect(() => buildTenantItemFilter({ category: "users", id: ITEM, tenantId: TENANT, userId: USER })).toThrow();
    });
});

describe("getMembershipTenantId", () => {
    it("reads populated and unpopulated tenantId", () => {
        expect(getMembershipTenantId(makeUserTenant())).toBe(TENANT);
        expect(getMembershipTenantId(makeUserTenant({ tenantId: TENANT }))).toBe(TENANT);
    });

    it("throws without a membership tenant", () => {
        expect(() => getMembershipTenantId(null)).toThrow();
        expect(() => getMembershipTenantId(makeUserTenant({ tenantId: undefined }))).toThrow();
    });
});

describe("findTenantItem", () => {
    it("queries by { _id, tenantId } and unwraps the array", async () => {
        const item = { _id: ITEM, tenantId: TENANT, status: "active" };
        const getDataFromDb = vi.fn().mockResolvedValue([item]);
        const out = await findTenantItem({ category: "tasks", id: ITEM, tenantId: TENANT, models: {}, getDataFromDb });
        expect(out).toBe(item);
        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "tasks", data: { _id: ITEM, tenantId: TENANT } }),
        );
    });

    it("returns null when nothing matches", async () => {
        const getDataFromDb = vi.fn().mockResolvedValue([]);
        expect(await findTenantItem({ category: "tasks", id: ITEM, tenantId: TENANT, models: {}, getDataFromDb })).toBeNull();
    });

    it("rejects invalid ids before querying", async () => {
        const getDataFromDb = vi.fn();
        await expect(
            findTenantItem({ category: "tasks", id: { $ne: null }, tenantId: TENANT, models: {}, getDataFromDb }),
        ).rejects.toThrow();
        expect(getDataFromDb).not.toHaveBeenCalled();
    });
});

describe("buildCascadeDeleteFilter", () => {
    const hook = { "from.id": "_id", "from.kind": "applied_addons" };

    it("resolves field references, keeps literals and adds tenantId", () => {
        expect(buildCascadeDeleteFilter(hook, { _id: ITEM, tenantId: TENANT }, TENANT)).toEqual({
            "from.id": ITEM,
            "from.kind": "applied_addons",
            tenantId: TENANT,
        });
    });

    it("skips the cascade when the referenced id field is missing", () => {
        expect(buildCascadeDeleteFilter(hook, { tenantId: TENANT }, TENANT)).toBeNull();
    });

    it("skips a literal-only filter (would match every row of that kind)", () => {
        expect(buildCascadeDeleteFilter({ "from.kind": "applied_addons" }, { _id: ITEM }, TENANT)).toBeNull();
    });

    it("item data can't override the tenant", () => {
        const out = buildCascadeDeleteFilter({ "from.id": "_id", tenantId: "otherTenant" }, { _id: ITEM, otherTenant: "x" }, TENANT);
        expect(out?.tenantId).toBe(TENANT);
    });

    it("skips without a valid tenant", () => {
        expect(buildCascadeDeleteFilter(hook, { _id: ITEM }, "")).toBeNull();
    });
});

describe("resolveHookFilter", () => {
    it("resolves references, keeps literals and adds no tenant", () => {
        expect(resolveHookFilter({ scopeId: "_id", status: "active" }, { _id: ITEM })).toEqual({
            scopeId: ITEM,
            status: "active",
        });
    });

    it("fails closed when an id reference is missing", () => {
        expect(resolveHookFilter({ _id: "linkedTaskId" }, { _id: ITEM })).toBeNull();
    });

    it("fails closed when a referenced value is a query operator", () => {
        expect(resolveHookFilter({ _id: "incomingEmailId" }, { incomingEmailId: { $ne: null } })).toBeNull();
    });

    it("fails closed on a missing or literal-only filter", () => {
        expect(resolveHookFilter(undefined, { _id: ITEM })).toBeNull();
    });

    it("rejects a resolved array (would act as $in) and other non-scalar values", () => {
        expect(resolveHookFilter({ scopeId: "relatedIds" }, { relatedIds: [ITEM, USER] })).toBeNull();
        expect(resolveHookFilter({ scopeId: "parent" }, { parent: { _id: ITEM } })).toBeNull();
        expect(resolveHookFilter({ scopeId: "at" }, { at: new Date() })).toBeNull();
    });

    it("rejects a non-scalar literal and keeps scalar literals and ObjectIds", () => {
        expect(resolveHookFilter({ scopeId: "_id", status: ["a", "b"] }, { _id: ITEM })).toBeNull();
        const oid = new ObjectId(ITEM);
        expect(resolveHookFilter({ scopeId: "_id", kind: "edit", n: 1 }, { _id: oid })).toEqual({
            scopeId: oid,
            kind: "edit",
            n: 1,
        });
        expect(resolveHookFilter({ status: "active" }, { _id: ITEM })).toBeNull();
    });
});
