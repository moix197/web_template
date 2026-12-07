/**
 * aiEmailDrafts update whitelist: every role that can update drafts may write
 * only editedReply and status (status is further gated by the transition guard,
 * see aiEmailDraftsTransitions.test.ts). Runs the real field-cap logic
 * (allowedFieldsForAction) against the real roles registry and draft config.
 */
import { describe, it, expect } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { expandPermissions, hasAll } from "@moix197/web_auth/src/server/helpers";
import { industryRoleRegistry } from "@/data/roles/registry";
import aiEmailDrafts from "@/data/config/aiEmailDrafts";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

function draftUpdateFields(industry: string, role: string): string[] {
    const allowed = allowedFieldsForAction(
        aiEmailDrafts,
        "update",
        { tenantRole: role },
        { categoryName: "aiEmailDrafts", industry, tenantRoleKey: role },
    );
    return [...allowed].sort();
}

// Same category gate requireUserWithRole applies before /api/update runs.
const passesUpdateGate = (industry: string, role: string) =>
    hasAll(expandPermissions(industry, role), ["aiEmailDrafts:update"]);

const rolesThatUpdateDrafts = Object.entries(industryRoleRegistry).flatMap(([industry, roles]) =>
    Object.keys(roles)
        .filter((role) => passesUpdateGate(industry, role))
        .map((role) => [industry, role] as const),
);

describe("aiEmailDrafts field permissions", () => {
    it("only owner/admin roles can update drafts", () => {
        expect(rolesThatUpdateDrafts).toEqual([
            ["weddings", "owner"],
            ["weddings", "powerAdmin"],
            ["weddings", "admin"],
            ["gyms", "owner"],
            ["gyms", "admin"],
        ]);
    });

    it.each(rolesThatUpdateDrafts)("%s %s may update only editedReply and status", (industry, role) => {
        expect(draftUpdateFields(industry, role)).toEqual(["editedReply", "status"]);
    });

    it.each([
        ["weddings", "admin"],
        ["gyms", "admin"],
    ])("%s %s cannot update any other draft field", (industry, role) => {
        const fields = draftUpdateFields(industry, role);
        for (const name of ["draftReply", "summary", "intent", "confidenceScore", "policyViolations"]) {
            expect(fields).not.toContain(name);
        }
    });

    it("roles without the category grant are stopped at the update gate", () => {
        expect(passesUpdateGate("gyms", "trainer")).toBe(false);
        expect(passesUpdateGate("weddings", "editor")).toBe(false);
        expect(passesUpdateGate("system", "owner")).toBe(false);
    });
});
