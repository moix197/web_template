/**
 * allowedFieldsForAction / getFieldWhitelist against the example app's roles
 * and the real configs: malformed config shapes and hostile client-supplied names fail
 * closed instead of throwing, and pinned role/category pairs are checked with
 * literal expectations (independent of the permission helpers under test).
 */
import { describe, it, expect } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { getFieldWhitelist, isParentScopedGrant } from "@moix197/web_auth/src/server/helpers";
import { exampleRoleRegistry as industryRoleRegistry } from "./exampleApp/roles";
import { getConfigByCategory } from "@/data/config/configs";
import type { CategoryAccessConfig } from "@moix197/web_auth/src/types";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

type Action = "read" | "update" | "create" | "delete";

function fields(
    industry: string,
    role: string,
    category: string,
    action: Action,
    opts: { parentCategory?: string; cfg?: CategoryAccessConfig } = {},
): string[] {
    const cfg = opts.cfg ?? getConfigByCategory(industry)[category];
    return [
        ...allowedFieldsForAction(
            cfg,
            action,
            { tenantRole: role, systemRole: "user" },
            { categoryName: category, industry, tenantRoleKey: role, parentCategory: opts.parentCategory },
        ),
    ];
}

describe("malformed config shapes fail closed", () => {
    it("invoices has `forms.create: []`: create yields no fields instead of throwing", () => {
        expect(() => fields("workshop", "owner", "invoices", "create")).not.toThrow();
        expect(fields("workshop", "owner", "invoices", "create")).toEqual([]);
    });

    it.each(["users", "payments", "transactions", "expensesModels"])(
        "%s has no read form: even a '*' role gets no read fields",
        (category) => {
            expect(fields("kiosk", "owner", category, "read")).toEqual([]);
        },
    );

    it("skips form entries without a string name", () => {
        const cfg = { forms: { read: { values: [null, { name: 3 }, { name: "title" }] } } };
        expect(fields("workshop", "owner", "plans", "read", { cfg })).toEqual(["title"]);
    });

    it("skipRoleCheckForCreate with a non-array form yields no fields", () => {
        const cfg = { skipRoleCheckForCreate: true, forms: { create: [] } };
        expect(fields("workshop", "guest", "tenants", "create", { cfg })).toEqual([]);
    });
});

describe("hostile parentCategory against a parent-scoped grant", () => {
    it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])("%j yields an empty cap, no throw", (parent) => {
        expect(getFieldWhitelist("workshop", "apprentice", "fileSystem", "read", parent)).toEqual(new Set());
        expect(fields("workshop", "apprentice", "comments", "read", { parentCategory: parent })).toEqual([]);
    });

    it.each(["__proto__", "constructor"])("hostile category %j is not a parent-scoped grant", (category) => {
        expect(isParentScopedGrant("workshop", "apprentice", category, "read")).toBe(false);
    });
});

describe("isActive activation toggle (update)", () => {
    const cfg = {
        access: { tenant: { update: ["admin"] } },
        forms: { update: { hasSepareteActivationToggle: true, values: [{ name: "title" }] } },
    };

    it("adds isActive for a role holding the category update grant (workshop admin, plans:*)", () => {
        expect(fields("workshop", "admin", "plans", "update", { cfg }).sort()).toEqual(["isActive", "title"]);
    });

    it("never adds isActive for a role without any plans grant (technician)", () => {
        expect(fields("workshop", "technician", "plans", "update", { cfg })).toEqual([]);
    });

    it("never adds isActive on read", () => {
        const readCfg = { forms: { read: { hasSepareteActivationToggle: true, values: [{ name: "title" }] } } };
        expect(fields("workshop", "admin", "plans", "read", { cfg: readCfg })).toEqual(["title"]);
    });
});

// Pinned from `exampleApp/` by hand; do not derive from hasAll/expandPermissions.
describe("pinned read expectations (independent oracle)", () => {
    it.each([
        ["workshop", "technician", "appointments", undefined, true],
        ["workshop", "technician", "plans", undefined, false],
        ["workshop", "technician", "comments", undefined, false],
        ["workshop", "technician", "comments", "appointments", true],
        ["workshop", "apprentice", "fileSystem", "appointments", true],
        ["workshop", "apprentice", "fileSystem", "inspections", false],
        ["workshop", "viewer", "userTenants", undefined, false],
        ["workshop", "admin", "plans", undefined, true],
        ["kiosk", "owner", "contacts", undefined, true],
        ["kiosk", "cashier", "contacts", undefined, false],
    ] as const)("%s/%s read %s (parent %s) -> %s", (industry, role, category, parent, expected) => {
        expect(fields(industry, role, category, "read", { parentCategory: parent }).length > 0).toBe(expected);
    });

    it("technician reads only seqId/title of repairs (array fieldPermissions cap)", () => {
        expect(fields("workshop", "technician", "repairs", "read").sort()).toEqual(["seqId", "title"]);
    });
});
