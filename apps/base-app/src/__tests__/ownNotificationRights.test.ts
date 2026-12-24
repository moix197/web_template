/**
 * What `withOwnNotifications` adds to a role, for every shape of role: reading
 * and updating notifications, nothing else. Whose notifications: that is
 * `integration/ownNotifications.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import { expandPermissions, getCategoryPermissions } from "@moix197/web_auth/src/server/helpers";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { realtimeTenantRoles } from "@moix197/web_auth/src/server/realtimeSessions";
import { basicConfigs } from "@/data/config/configs";
import { withOwnNotifications } from "@/data/roles/ownNotifications";
import type { IndustryRoles, RoleTemplate } from "@/data/roles/registry";
import { buildStandardRoles } from "@/data/roles/standardRoles";
import { exampleRoleRegistry, writtenRoles } from "./exampleApp/roles";

const OWN = ["notifications:read", "notifications:update"];
const makeRole = (overrides: Partial<RoleTemplate> = {}): RoleTemplate => ({ key: "clerk", label: "Clerk", rank: 5, permissions: ["repairs:read"], ...overrides });

const before: Record<string, IndustryRoles> = {
    standard: buildStandardRoles(["repairs"]),
    written: writtenRoles,
    app: {
        clerk: makeRole(),
        reader: makeRole({ key: "reader", permissions: ["repairs:read", "notifications:read"] }),
        limited: makeRole({ key: "limited", fieldPermissions: { notifications: { read: ["title"], update: ["read"] } } }),
        lead: makeRole({ key: "lead", inherits: ["clerk"], permissions: [] }),
        everything: makeRole({ key: "everything", permissions: ["*"] }),
        nothing: makeRole({ key: "nothing", permissions: [] }),
    },
};
const after = Object.fromEntries(Object.entries(before).map(([set, roles]) => [set, withOwnNotifications(roles)]));
const cases = Object.entries(before).flatMap(([set, roles]) => Object.keys(roles).map((role) => [set, role] as const));

function setRoles(registry: Record<string, IndustryRoles>) {
    setAuthConfig({ checkIfItemExistsOnDb: null, basicModels: null, basicConfigs: null, industryRoleRegistry: registry, secret: "" });
}
function heldWith(registry: Record<string, IndustryRoles>, set: string, role: string): string[] {
    setRoles(registry);
    return [...expandPermissions(set, role)];
}

describe("the right to one's own notifications", () => {
    it.each(cases)("%s/%s gains nothing but reading and updating them", (set, role) => {
        const old = heldWith(before, set, role);
        const now = heldWith(after, set, role);
        expect(now).toEqual(expect.arrayContaining(old));
        expect(OWN).toEqual(expect.arrayContaining(now.filter((right) => !old.includes(right))));
        const { permissions } = after[set]![role]!;
        expect(after[set]![role]).toEqual({ ...before[set]![role], permissions });
    });

    it("reaches every role that has a right, also through a role it inherits, and leaves an empty role empty", () => {
        for (const [set, role] of cases) {
            const rights = getCategoryPermissions(new Set(heldWith(after, set, role)), "notifications");
            const works = heldWith(before, set, role).length > 0;
            expect([rights.read, rights.update], `${set}/${role}`).toEqual([works, works]);
        }
        expect(heldWith(after, "app", "nothing")).toEqual([]);
        expect(heldWith(after, "written", "guest")).toEqual([]);
    });

    it("changes no list of roles that get live updates", () => {
        setRoles(before);
        const old = realtimeTenantRoles().sort();
        setRoles(after);
        expect(realtimeTenantRoles().sort()).toEqual(old);
    });

    it("keeps an app's own field limits on notifications", () => {
        setRoles(after);
        const fields = (role: string, action: "read" | "update" | "create") =>
            [...allowedFieldsForAction(basicConfigs.notifications, action, { tenantRole: role }, { categoryName: "notifications", industry: "app", tenantRoleKey: role })].sort();
        expect(fields("limited", "read")).toEqual(["title"]);
        expect(fields("limited", "update")).toEqual(["read"]);
        expect(fields("clerk", "update")).toEqual(["read", "readAt"]);
        expect(fields("clerk", "create")).toEqual([]);
    });

    it("is in the registry the app runs with, for every role but the empty one", () => {
        setRoles(exampleRoleRegistry);
        for (const [industry, roles] of Object.entries(exampleRoleRegistry)) {
            for (const role of Object.keys(roles).filter((key) => key !== "guest")) {
                const rights = getCategoryPermissions(expandPermissions(industry, role), "notifications");
                expect([rights.read, rights.update], `${industry}/${role}`).toEqual([true, true]);
            }
        }
    });
});
