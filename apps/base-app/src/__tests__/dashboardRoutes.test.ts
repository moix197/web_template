import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isGlobalRoute, RESERVED_WORKSPACE_SLUGS } from "@/lib/dashboardRoutes";

const APP = path.resolve(__dirname, "../app");

/** Folders that answer `/dashboard/<name>` before `[tenantSlug]` does, also inside route groups such as `(product)`. */
function staticDashboardFolders(): string[] {
    const groups = readdirSync(APP).filter((name) => name.startsWith("("));
    const roots = ["dashboard", ...groups.map((group) => `${group}/dashboard`)].map((dir) => path.join(APP, dir)).filter((dir) => existsSync(dir));
    return roots
        .flatMap((dir) => readdirSync(dir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && /^[a-z]/i.test(entry.name))
        .map(({ name }) => name);
}

describe("addresses under /dashboard that are not a workspace", () => {
    it("every fixed page is reserved (a new one also needs a migration for workspaces that have its name)", () => {
        const folders = staticDashboardFolders();
        expect(folders).toContain("settings");
        expect(RESERVED_WORKSPACE_SLUGS).toEqual(expect.arrayContaining(folders));
    });

    it.each(["/dashboard/settings", "/dashboard/workspaces/new", "/dashboard/acceptinvite"])("%s has no workspace", (pathname) => {
        expect(isGlobalRoute(pathname)).toBe(true);
    });

    it.each(["/dashboard/settings-studio", "/dashboard/profile-photos/projects", "/dashboard/acme", "/dashboard", null])("%s is not one of them", (pathname) => {
        expect(isGlobalRoute(pathname)).toBe(false);
    });
});
