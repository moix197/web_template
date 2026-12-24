/** Which categories each role of this app's registered industries can read; review any change. The rules for every role are in core's `rbacReadMatrix.test.ts`. */
import { describe, it, expect, vi } from "vitest";

// The app's own industries only, without the example app of core's tests
vi.mock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings: {} }));
vi.mock("@moix197/product/server", () => ({ serverSettings: {} }));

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

type CategoryConfig = { forms?: Record<string, { values?: unknown }> };

function categoriesFor(industry: string): Record<string, CategoryConfig> {
    return getConfigByCategory(industry) as unknown as Record<string, CategoryConfig>;
}

function readFields(industry: string, role: string, category: string): string[] {
    const cfg = categoriesFor(industry)[category];
    const names = { categoryName: category, industry, tenantRoleKey: role };
    return [...allowedFieldsForAction(cfg, "read", { tenantRole: role, systemRole: "user" }, names)];
}

const roleCases = Object.entries(industryRoleRegistry).flatMap(([industry, roles]) =>
    Object.keys(roles).map((role) => [industry, role] as const),
);

describe("roles of the registered industries", () => {
    it("readable categories per role", () => {
        const matrix: Record<string, string[]> = {};
        for (const [industry, role] of roleCases) {
            matrix[`${industry}/${role}`] = Object.entries(categoriesFor(industry))
                .filter(([, cfg]) => Array.isArray(cfg?.forms?.read?.values))
                .filter(([category]) => readFields(industry, role, category).length > 0)
                .map(([category]) => category)
                .sort();
        }
        expect(matrix).toMatchSnapshot();
    });
});
