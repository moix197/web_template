/**
 * Registry-wide RBAC matrix for allowedFieldsForAction, run against every role
 * registered here (the example app's included) and the real configs. allowedFieldsForAction is the only per-category
 * gate of /api/getBulkData, so a role must never get fields for a category it
 * holds no grant for (category permission or registry fieldPermissions).
 * The snapshot pins which categories core's and the example app's roles can
 * read; review any change. Other roles: `product/rbacReadMatrix.test.ts`.
 */
import { describe, it, expect } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { expandPermissions, getFieldWhitelist, hasAll } from "@moix197/web_auth/src/server/helpers";
import { exampleRoleRegistry as industryRoleRegistry } from "./exampleApp/roles";
import { getConfigByCategory } from "@/data/config/configs";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

const ACTIONS = ["read", "update", "create"] as const;
type MatrixAction = (typeof ACTIONS)[number];

type CategoryConfig = { forms?: Record<string, { values?: unknown }>; skipRoleCheckForCreate?: boolean };

function categoriesFor(industry: string): Record<string, CategoryConfig> {
    return getConfigByCategory(industry) as unknown as Record<string, CategoryConfig>;
}

function hasFormValues(cfg: CategoryConfig, action: MatrixAction): boolean {
    return Array.isArray(cfg?.forms?.[action]?.values);
}

function allowedFields(industry: string, role: string, category: string, action: MatrixAction): string[] {
    const cfg = categoriesFor(industry)[category];
    const fields = allowedFieldsForAction(
        cfg,
        action,
        { tenantRole: role, systemRole: "user" },
        { categoryName: category, industry, tenantRoleKey: role },
    );
    return [...fields];
}

function holdsGrant(industry: string, role: string, category: string, action: MatrixAction): boolean {
    if (hasAll(expandPermissions(industry, role), [`${category}:${action}`])) return true;
    const whitelist = getFieldWhitelist(industry, role, category, action);
    return whitelist !== null && whitelist.size > 0;
}

const roleCases = Object.entries(industryRoleRegistry).flatMap(([industry, roles]) =>
    Object.keys(roles).map((role) => [industry, role] as const),
);

describe("RBAC field matrix (real registry + configs)", () => {
    it.each(roleCases)("%s/%s gets fields only for categories it holds a grant for", (industry, role) => {
        const leaks: string[] = [];
        for (const [category, cfg] of Object.entries(categoriesFor(industry))) {
            for (const action of ACTIONS) {
                if (!hasFormValues(cfg, action)) continue;
                if (action === "create" && cfg?.skipRoleCheckForCreate) continue;
                const granted = allowedFields(industry, role, category, action).length > 0;
                if (granted && !holdsGrant(industry, role, category, action)) {
                    leaks.push(`${category}:${action}`);
                }
            }
        }
        expect(leaks).toEqual([]);
    });

    // The provider's subscription id stays on the server, for every role.
    it.each(roleCases)("%s/%s can neither read nor write a subscription's provider id", (industry, role) => {
        for (const action of ACTIONS) {
            const fields = allowedFields(industry, role, "subscriptions", action);
            expect(fields.filter((field) => field.startsWith("providerSubscription"))).toEqual([]);
        }
        expect(allowedFields(industry, role, "checkoutSessions", "read")).not.toContain("providerSessionId");
    });

    it("readable categories per role", () => {
        const matrix: Record<string, string[]> = {};
        for (const [industry, role] of roleCases.filter(([key]) => ["system", "workshop", "kiosk"].includes(key))) {
            matrix[`${industry}/${role}`] = Object.entries(categoriesFor(industry))
                .filter(([, cfg]) => hasFormValues(cfg, "read"))
                .filter(([category]) => allowedFields(industry, role, category, "read").length > 0)
                .map(([category]) => category)
                .sort();
        }
        expect(matrix).toMatchSnapshot();
    });
});
