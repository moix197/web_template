/**
 * Wildcards grant only from the HELD side. A required "*" used to match any
 * held permission, so every role with one permission passed the category gate
 * of allowedFieldsForAction and read every field of every category.
 */
import { describe, it, expect } from "vitest";
import { setAuthConfig } from "../../config";
import { allowedFieldsForAction, requireDeletePermission } from "../server/guard";
import { hasAll, hasAny, hasAnyPerm } from "../server/helpers";

const registry = {
    test: {
        root: { key: "root", permissions: ["*"] },
        plansAdmin: { key: "plansAdmin", permissions: ["plans:*"] },
        plansReader: { key: "plansReader", permissions: ["plans:read"] },
        tasksOnly: { key: "tasksOnly", permissions: ["tasks:read", "tasks:update"] },
        plansPeek: {
            key: "plansPeek",
            permissions: ["tasks:read"],
            fieldPermissions: { plans: { read: ["name"] } },
        },
        plansCapped: {
            key: "plansCapped",
            permissions: ["plans:*"],
            fieldPermissions: { plans: { update: ["price"] } },
        },
        fieldGrant: { key: "fieldGrant", permissions: ["plans.fields:name:read"] },
        noPerms: { key: "noPerms", permissions: [] },
    },
};

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry: registry,
    secret: "",
});

const plansConfig = {
    forms: {
        read: { values: [{ name: "name" }, { name: "price" }] },
        update: { values: [{ name: "name" }, { name: "price" }] },
    },
};

function fields(role: string, action: "read" | "update" = "read"): string[] {
    const set = allowedFieldsForAction(
        plansConfig,
        action,
        { tenantRole: role, systemRole: "user" },
        { categoryName: "plans", industry: "test", tenantRoleKey: role },
    );
    return [...set].sort();
}

describe("permission matching", () => {
    it("a required '*' is not satisfied by an ordinary permission", () => {
        const perms = new Set(["tasks:read"]);
        expect(hasAnyPerm(perms, ["*"])).toBe(false);
        expect(hasAll(perms, ["*"])).toBe(false);
        expect(hasAny(perms, ["*:read"])).toBe(false);
        expect(hasAll(new Set(["tasks:update"]), ["*:update"])).toBe(false);
    });

    it("held wildcards still match", () => {
        expect(hasAll(new Set(["*"]), ["plans:read", "*"])).toBe(true);
        expect(hasAll(new Set(["plans:*"]), ["plans:read", "plans:delete"])).toBe(true);
        expect(hasAll(new Set(["*:read"]), ["plans:read"])).toBe(true);
        expect(hasAll(new Set(["plans:*"]), ["tasks:read"])).toBe(false);
    });

    it("compares every segment of a field permission", () => {
        const perms = new Set(["plans.fields:name:read"]);
        expect(hasAnyPerm(perms, ["plans.fields:name:read"])).toBe(true);
        expect(hasAnyPerm(perms, ["plans.fields:name:update"])).toBe(false);
        expect(hasAnyPerm(new Set(["plans.fields:name:*"]), ["plans.fields:name:update"])).toBe(true);
    });
});

describe("allowedFieldsForAction category gate", () => {
    it("denies a role whose permissions are all for other categories", () => {
        expect(fields("tasksOnly")).toEqual([]);
        expect(fields("tasksOnly", "update")).toEqual([]);
        expect(fields("noPerms")).toEqual([]);
    });

    it("grants a role holding '*', 'plans:*' or 'plans:read'", () => {
        expect(fields("root")).toEqual(["name", "price"]);
        expect(fields("plansAdmin")).toEqual(["name", "price"]);
        expect(fields("plansReader")).toEqual(["name", "price"]);
    });

    it("keeps write fields unchanged for a role holding the category grant", () => {
        expect(fields("root", "update")).toEqual(["name", "price"]);
        expect(fields("plansAdmin", "update")).toEqual(["name", "price"]);
    });

    it("a read grant yields no write fields", () => {
        expect(fields("plansReader", "update")).toEqual([]);
    });

    it("a fieldPermissions whitelist grants only its own fields", () => {
        expect(fields("plansPeek")).toEqual(["name"]);
        expect(fields("plansPeek", "update")).toEqual([]);
    });

    it("a fieldPermissions whitelist still caps a wildcard grant", () => {
        expect(fields("plansCapped", "update")).toEqual(["price"]);
        expect(fields("plansCapped")).toEqual(["name", "price"]);
    });

    it("a lone per-field permission does not open the category", () => {
        expect(fields("fieldGrant")).toEqual([]);
    });
});

describe("requireDeletePermission", () => {
    const del = (role: string) => () =>
        requireDeletePermission(plansConfig, { categoryName: "plans", industry: "test", tenantRoleKey: role });

    it("rejects a role without plans:delete", () => {
        expect(del("tasksOnly")).toThrow(/permission/);
        expect(del("plansReader")).toThrow(/permission/);
    });

    it("allows '*' and 'plans:*'", () => {
        expect(del("root")).not.toThrow();
        expect(del("plansAdmin")).not.toThrow();
    });
});
