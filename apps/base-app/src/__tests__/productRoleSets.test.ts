import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ProductRole } from "@moix197/helpers";
import { buildProductRoleSets } from "@/data/roles/productRoleSets";
import { industryRoleRegistry } from "@/data/roles/registry";
import { industryRegistry } from "@/industries/registry";
import { writtenRoles } from "./exampleApp/roles";
import { serverSettings } from "./exampleApp/server";

const workshop = { ...industryRegistry.byKey.workshop!, roles: "custom" as const };
const industries = { byKey: { ...industryRegistry.byKey, workshop } };
const { system } = industryRoleRegistry as { system: (typeof industryRoleRegistry)[string] };
const [coordinator, technician, apprentice] = serverSettings.roles.workshop;
const { owner, powerAdmin, admin, guest } = writtenRoles as Record<keyof typeof writtenRoles, ProductRole>;
const written: readonly ProductRole[] = [owner, powerAdmin, admin, coordinator!, technician!, apprentice!, guest];

const build = (roles: readonly ProductRole[], industry = "workshop", registry: Parameters<typeof buildProductRoleSets>[1] = industries) =>
    buildProductRoleSets({ [industry]: roles }, registry, { system });
const without = (role: ProductRole, permission: string) => role.permissions.filter((held) => held !== permission);

describe("an industry's whole role set", () => {
    it("is used exactly as written, in that order, in place of core's three roles", () => {
        const set = build(written).workshop!;
        expect(Object.keys(set)).toEqual(["owner", "powerAdmin", "admin", "coordinator", "technician", "apprentice", "guest"]);
        expect(Object.values(set)).toEqual(written);
    });

    describe("in the running app", () => {
        let held: (role: string, permission: string) => boolean;
        beforeAll(async () => {
            const { setAuthConfig } = await import("@moix197/web_auth/config");
            const { expandPermissions, hasAnyPerm } = await import("@moix197/web_auth/src/server/helpers");
            setAuthConfig({ industryRoleRegistry: { workshop: build(written).workshop! } });
            held = (role, permission) => hasAnyPerm(expandPermissions("workshop", role), [permission]);
        });

        it("lets only the owner reach credentials and invoices, and nobody delete the workspace or read accounts and history", () => {
            for (const permission of ["merchantAccounts:read", "emailIntegrations:update", "invoices:read"]) {
                expect(written.filter(({ key }) => held(key, permission)).map(({ key }) => key), permission).toEqual(["owner", "powerAdmin"]);
            }
            for (const permission of ["tenants:delete", "users:read", "userActivity:read", "transactions:read"]) {
                expect(written.filter(({ key }) => held(key, permission)), permission).toEqual([]);
            }
        });
    });

    it("is loaded by the registry, which then adds none of core's roles", async () => {
        vi.resetModules();
        vi.doMock("@moix197/product", async (importActual) => {
            const { settings } = await import("./exampleApp/settings");
            return { ...(await importActual<object>()), settings: { industries: settings.industries.map((entry) => (entry.key === "workshop" ? { ...entry, roles: "custom" } : entry)) } };
        });
        vi.doMock("@moix197/product/server", () => ({ serverSettings: { roleSets: { workshop: written } } }));
        const { industryRoleRegistry: loaded } = await import("@/data/roles/registry");
        expect(Object.keys(loaded.workshop!)).not.toContain("member");
        expect(loaded.workshop!.owner).toEqual(owner);
        // Written without them; the registry adds the rights to one's own notifications
        const ownNotifications = ["notifications:read", "notifications:update"];
        expect(admin.permissions).not.toEqual(expect.arrayContaining(ownNotifications));
        expect(loaded.workshop!.admin!.permissions).toEqual([...admin.permissions, ...ownNotifications]);
        expect(loaded.workshop!.guest).toEqual(guest);
        expect(Object.keys(loaded.kiosk!)).toEqual(["owner", "member", "viewer"]);
    });
});

describe("startup stops on a role set", () => {
    const replace = (change: Partial<ProductRole>, key = "owner") => written.map((role) => (role.key === key ? { ...role, ...change } : role));

    it.each<[string, readonly ProductRole[], RegExp]>([
        ["without an owner", [admin], /needs an "owner"/],
        ["whose owner could not open the dashboard", replace({ permissions: without(owner, "tenants:read") }), /tenants:read/],
        ["whose owner is not above the others", replace({ rank: 90 }), /owner's rank must be 100/],
        ["with a role ranked as the owner", replace({ rank: 100 }, "technician"), /less than the owner's/],
        ["with every right", replace({ permissions: ["*"] }), /must look like/],
        ["whose owner deletes the workspace", replace({ permissions: [...owner.permissions, "tenants:*"] }), /on "tenants" it can only create, read, update/],
        ["whose owner reads accounts", replace({ permissions: [...owner.permissions, "users:read"] }), /may touch "users"/],
        ["whose owner reads history", replace({ permissions: [...owner.permissions, "userActivity:read"] }), /may touch "userActivity"/],
        ["whose owner changes one field of the workspace by name", replace({ permissions: [...owner.permissions, "tenants.fields:industry:update"] }), /use fieldPermissions/],
        ["whose owner may rewrite an email", replace({ fieldPermissions: { ...owner.fieldPermissions, incomingEmails: { update: ["body"] } } }), /within mailboxStatus/],
        ["whose owner has no limit on emails", replace({ fieldPermissions: undefined }), /within mailboxStatus/],
        ["whose admin may rewrite a draft", replace({ fieldPermissions: { aiEmailDrafts: { update: ["draftReply"] } } }, "admin"), /within editedReply, status/],
        ["whose admin reads payment credentials", replace({ permissions: [...admin.permissions, "merchantAccounts:read"] }, "admin"), /may touch "merchantAccounts"/],
        ["whose admin reads email credentials", replace({ permissions: [...admin.permissions, "emailIntegrations:read"] }, "admin"), /may touch "emailIntegrations"/],
        ["whose admin creates workspaces", replace({ permissions: [...admin.permissions, "tenants:create"] }, "admin"), /it can only read, update/],
        ["with another role that manages members", replace({ permissions: ["userTenants:update"] }, "technician"), /can only be read/],
        ["with another role that sees invoices", replace({ permissions: ["invoices:read"] }, "technician"), /may touch "invoices"/],
        ["with another role that sees everything", replace({ globalVisibility: ["*"] }, "technician"), /must name each category/],
        ["with another role that inherits the administrator", replace({ inherits: ["admin"] }, "technician"), /through "admin"/],
        ["with an account's name", replace({ key: "banned" }, "guest"), /core uses this name for accounts/],
        ["with a second owner by another spelling", [...written, { ...owner, key: "oWner", rank: 90 }], /used twice/],
        ["with a disguised administrator", [owner, { ...admin, key: "aDmin" }], /write it "admin"/],
        ["with another industry's category", replace({ permissions: ["books:read"] }, "guest"), /"books" is not a category/],
    ])("%s", (_name, roles, message) => expect(() => build(roles)).toThrow(message));

    it("for the system, an unknown industry, or one that did not ask for it", () => {
        for (const industry of ["system", "nowhere", "constructor"]) expect(() => build(written, industry), industry).toThrow(/not an industry of the product/);
        expect(() => build(written, "workshop", industryRegistry)).toThrow(/must say roles: "custom"/);
    });
});
