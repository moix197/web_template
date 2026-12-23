import { describe, it, expect, vi } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import { expandPermissions, hasAll } from "@moix197/web_auth/src/server/helpers";
import { runMembershipChangeGuard } from "@moix197/server-helpers/src/membershipGuard";
import type { HookRead } from "@moix197/server-helpers/src/tenantPinnedRead";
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
        const perms = weddings!.editor!.permissions;
        expect(perms).toEqual(expect.arrayContaining(["tenants:read", "userTenants:read"]));
        expect(perms.filter((p) => /^(tenants|userTenants):(?!read$)/.test(p))).toEqual([]);
    });

    it("admin manages members but cannot delete the tenant", () => {
        const perms = weddings!.admin!.permissions;
        expect(perms).not.toContain("tenants:*");
        expect(perms).not.toContain("tenants:delete");
        expect(perms).not.toContain("userTenants:*");
        expect(perms).toEqual(
            expect.arrayContaining(["userTenants:read", "userTenants:update", "userTenants:delete"]),
        );
    });

    it("only the top system role can write platform plans; system user may only read them", () => {
        const system = industryRoleRegistry.system;
        const top = Object.values(system!).reduce((a, b) => (b.rank > a.rank ? b : a));
        const planWrites = (perms: string[]) =>
            perms.filter((p) => /^plans:(\*|create|update|delete)$/.test(p));

        expect(top.key).toBe("owner");
        expect(system!.owner!.permissions).toContain("plans:*");
        expect(planWrites(system!.user!.permissions)).toEqual([]);
        expect(system!.user!.permissions).toContain("plans:read");
        expect(system!.user!.inherits ?? []).toEqual([]);
    });

    it("ranks admin below owner and powerAdmin", () => {
        expect(weddings!.admin!.rank).toBeLessThan(weddings!.powerAdmin!.rank);
        expect(weddings!.powerAdmin!.rank).toBeLessThan(weddings!.owner!.rank);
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
        expect(resolve("roles")?.map((o) => o.value)).toEqual(Object.keys(industryRoleRegistry.gyms!));
        expect(resolve("contacts")).toBeUndefined();
        expect(buildOptionsResolver(undefined)("roles")).toEqual([]);
    });
});

describe("standard role preset", () => {
    const loadStandardRoles = () => import("@/data/roles/standardRoles");
    const TENANT_ID = "64b000000000000000000001";
    const PRIVILEGED_PEOPLE_GRANT = /^(tenants|userTenants|invites):(?!read$)/;

    it("matches the signed-off table exactly", async () => {
        const { buildStandardRoles } = await loadStandardRoles();
        expect(buildStandardRoles(["patients", "visits"])).toStrictEqual({
            owner: { key: "owner", label: "Owner", rank: 100, permissions: ["*"], globalVisibility: ["*"] },
            member: {
                key: "member",
                label: "Member",
                rank: 50,
                permissions: [
                    "patients:create",
                    "patients:read",
                    "patients:update",
                    "visits:create",
                    "visits:read",
                    "visits:update",
                    "tenants:read",
                    "userTenants:read",
                    "userPreferences:*",
                ],
            },
            viewer: {
                key: "viewer",
                label: "Viewer",
                rank: 10,
                permissions: ["patients:read", "visits:read", "tenants:read", "userPreferences:*"],
            },
        });
    });

    it("gives member and viewer no people management, delete or wildcard grant", async () => {
        const { buildStandardRoles } = await loadStandardRoles();
        const roles = buildStandardRoles(["patients", "visits"]);
        for (const role of [roles.member, roles.viewer]) {
            expect(role!.permissions.filter((p) => PRIVILEGED_PEOPLE_GRANT.test(p))).toEqual([]);
            const broad = role!.permissions.filter((p) => p !== "userPreferences:*" && /:delete$|:\*$/.test(p));
            expect(broad).toEqual([]);
        }
    });

    it("puts owner on top", async () => {
        const { buildStandardRoles } = await loadStandardRoles();
        const ranks = Object.values(buildStandardRoles(["patients"])).map((r) => r.rank);
        expect(buildStandardRoles(["patients"]).owner!.rank).toBe(Math.max(...ranks));
    });

    describe("with the membership guard", () => {
        async function configureClinics() {
            const { buildStandardRoles } = await loadStandardRoles();
            setAuthConfig({
                checkIfItemExistsOnDb: null,
                basicModels: null,
                basicConfigs: null,
                industryRoleRegistry: { clinics: buildStandardRoles(["patients"]) },
                secret: "",
            });
        }

        function caller(role: string) {
            return { _id: "64b000000000000000000101", role, status: "active" as const, tenantId: { _id: TENANT_ID, industry: "clinics" } };
        }

        function update(role: string, target: Record<string, unknown>, changes: Record<string, unknown>) {
            const getCb = vi.fn<HookRead>().mockResolvedValue(target);
            return runMembershipChangeGuard({
                operation: "update",
                values: { _id: target._id, tenantId: TENANT_ID, ...changes },
                user: { userTenant: caller(role) },
                getCb,
                models: {},
            });
        }

        it("holds no userTenants or invites write grant for member", async () => {
            await configureClinics();
            const perms = expandPermissions("clinics", "member");
            for (const need of ["userTenants:update", "userTenants:delete", "invites:create", "tenants:update"]) {
                expect(hasAll(perms, [need]), need).toBe(false);
            }
        });

        it("rejects a member assigning the owner role", async () => {
            await configureClinics();
            const target = { _id: "64b000000000000000000102", role: "viewer", status: "active", tenantId: TENANT_ID };
            await expect(update("member", target, { role: "owner" })).rejects.toThrow(/higher than your own/);
        });

        it("treats owner as the top owner (may manage an unknown-role member)", async () => {
            await configureClinics();
            const target = { _id: "64b000000000000000000103", role: "legacy_role", status: "active", tenantId: TENANT_ID };
            await expect(update("owner", target, { role: "viewer" })).resolves.toBeUndefined();
            await expect(update("member", target, { role: "viewer" })).rejects.toThrow(/Only the workspace owner/);
        });
    });
});
