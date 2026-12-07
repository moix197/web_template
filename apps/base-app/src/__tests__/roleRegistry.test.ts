import { describe, it, expect } from "vitest";
import { industryRoleRegistry } from "@/data/roles/registry";
import { buildOptionsResolver } from "@/data/roles/utils";
import userTenants from "@/data/config/userTenants";

const weddings = industryRoleRegistry.weddings;

describe("industry role registry", () => {
    it("gives every role an explicit rank with owner on top", () => {
        for (const [industry, roles] of Object.entries(industryRoleRegistry)) {
            const ranks = Object.values(roles).map((r) => r.rank);
            ranks.forEach((rank) => expect(typeof rank).toBe("number"));
            expect(roles.owner?.rank, industry).toBe(Math.max(...ranks));
        }
    });

    it("editor holds read-only access to tenants and memberships", () => {
        const perms = weddings.editor.permissions;
        expect(perms).toEqual(expect.arrayContaining(["tenants:read", "userTenants:read"]));
        expect(perms.filter((p) => /^(tenants|userTenants):(?!read$)/.test(p))).toEqual([]);
    });

    it("admin manages members but cannot delete the tenant", () => {
        const perms = weddings.admin.permissions;
        expect(perms).not.toContain("tenants:*");
        expect(perms).not.toContain("tenants:delete");
        expect(perms).not.toContain("userTenants:*");
        expect(perms).toEqual(
            expect.arrayContaining(["userTenants:read", "userTenants:update", "userTenants:delete"]),
        );
    });

    it("only the top system role can write platform plans; system user may only read them", () => {
        const system = industryRoleRegistry.system;
        const top = Object.values(system).reduce((a, b) => (b.rank > a.rank ? b : a));
        const planWrites = (perms: string[]) =>
            perms.filter((p) => /^plans:(\*|create|update|delete)$/.test(p));

        expect(top.key).toBe("owner");
        expect(system.owner.permissions).toContain("plans:*");
        expect(planWrites(system.user.permissions)).toEqual([]);
        expect(system.user.permissions).toContain("plans:read");
        expect(system.user.inherits ?? []).toEqual([]);
    });

    it("ranks admin below owner and powerAdmin", () => {
        expect(weddings.admin.rank).toBeLessThan(weddings.powerAdmin.rank);
        expect(weddings.powerAdmin.rank).toBeLessThan(weddings.owner.rank);
    });
});

describe("userTenants config guards", () => {
    it("runs the membership guard on update and delete and opts out of bulk update", () => {
        expect(userTenants.forms.update.beforeUpdate).toEqual([
            { type: "validateMembershipChange", operation: "update" },
        ]);
        expect(userTenants.beforeDelete).toEqual([{ type: "validateMembershipChange", operation: "delete" }]);
        expect(userTenants.disableBulkUpdate).toBe(true);
    });
});

describe("buildOptionsResolver", () => {
    it("resolves roles to the industry's role keys and leaves other sources unresolved", () => {
        const resolve = buildOptionsResolver("gyms");
        expect(resolve("roles")?.map((o) => o.value)).toEqual(Object.keys(industryRoleRegistry.gyms));
        expect(resolve("contacts")).toBeUndefined();
        expect(buildOptionsResolver(undefined)("roles")).toEqual([]);
    });
});
