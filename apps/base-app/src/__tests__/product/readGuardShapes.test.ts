/** What some wedding and gym roles can read, written by hand (split from core's `readGuardShapes.test.ts`). */
import { describe, it, expect, vi } from "vitest";

// The app's own industries, without the example app of core's tests
vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");
import { setAuthConfig } from "@moix197/auth/config";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { industryRoleRegistry } from "@/data/roles/registry";
import { getConfigByCategory } from "@/data/config/configs";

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
    opts: { parentCategory?: string } = {},
): string[] {
    const cfg = getConfigByCategory(industry)[category];
    return [
        ...allowedFieldsForAction(
            cfg,
            action,
            { tenantRole: role, systemRole: "user" },
            { categoryName: category, industry, tenantRoleKey: role, parentCategory: opts.parentCategory },
        ),
    ];
}

// Pinned from the registry by hand; do not derive from hasAll/expandPermissions.
describe("pinned read expectations (independent oracle)", () => {
    it.each([
        ["weddings", "videographer", "tasks", undefined, true],
        ["weddings", "videographer", "plans", undefined, false],
        ["weddings", "videographer", "comments", undefined, false],
        ["weddings", "videographer", "comments", "tasks", true],
        ["weddings", "editor", "fileSystem", "tasks", true],
        ["weddings", "editor", "fileSystem", "weddings", false],
        ["weddings", "projectDirector", "userTenants", undefined, false],
        ["weddings", "admin", "plans", undefined, true],
        ["gyms", "owner", "contacts", undefined, true],
        ["gyms", "trainer", "contacts", undefined, false],
    ] as const)("%s/%s read %s (parent %s) -> %s", (industry, role, category, parent, expected) => {
        expect(fields(industry, role, category, "read", { parentCategory: parent }).length > 0).toBe(expected);
    });

    it("videographer reads only seqId/title of projects (array fieldPermissions cap)", () => {
        expect(fields("weddings", "videographer", "projects", "read").sort()).toEqual(["seqId", "title"]);
    });
});
