import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CategoryConfig, ProductIndustry, ProductRole, ProductServerSettings, ProductSettings } from "@moix197/helpers";
import { PROTECTED_CATEGORIES } from "@/lib/protectedCategories";
import type { IndustryRoles } from "@/data/roles/registry";
import { writtenRoles } from "./exampleApp/roles";

const title = { name: "title", label: { en: "Title", es: "Título" }, type: "text", validation: "text" } as const;
const category = (name: string) => ({
    data: { name, singularName: { en: name, es: name }, pluralName: { en: name, es: name }, scope: "all" },
    forms: { create: { values: [title] }, update: { values: [title, { ...title, name: "diagnosis" }] }, read: { values: [{ name: "title" }, { name: "diagnosis" }] } },
}) satisfies CategoryConfig;
const clinic: ProductIndustry = { key: "clinic", label: { en: "Clinic", es: "Clínica" }, categories: { visits: category("visits"), rooms: category("rooms") } };

const m = vi.hoisted(() => ({ settings: {} as ProductSettings, serverSettings: {} as ProductServerSettings }));
vi.mock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings: m.settings }));
vi.mock("@moix197/product/server", () => ({ serverSettings: m.serverSettings }));

const ACTIONS = ["create", "read", "update", "delete"] as const;
const nurse: ProductRole = {
    key: "nurse",
    label: "Nurse",
    rank: 40,
    permissions: ["visits:read", "visits:update", "contacts:*", "tenants:read", "userTenants:read"],
    fieldPermissions: { visits: { update: ["title"] } },
};
const headNurse: ProductRole = { key: "headNurse", label: "Head nurse", rank: 45, inherits: ["nurse"], permissions: ["rooms:*"], globalVisibility: ["visits"] };

async function loadRoles(roles: ProductServerSettings["roles"]) {
    vi.resetModules();
    Object.assign(m.settings, { industries: [clinic] });
    Object.assign(m.serverSettings, { roles });
    return (await import("@/data/roles/registry")).industryRoleRegistry;
}
const refuse = (change: Partial<ProductRole>, industry = "clinic") => expect(loadRoles({ [industry]: [{ ...nurse, ...change }] })).rejects;

describe("a product role", () => {
    let fields: (role: string, name: string, action: (typeof ACTIONS)[number], industry?: string) => string[];
    beforeAll(async () => {
        const industryRoleRegistry = await loadRoles({ clinic: [headNurse, nurse] });
        const { setAuthConfig } = await import("@moix197/web_auth/config");
        const { allowedFieldsForAction } = await import("@moix197/web_auth/src/server/guard");
        const { getConfigByCategory, basicConfigs } = await import("@/data/config/configs");
        setAuthConfig({ industryRoleRegistry });
        fields = (role, name, action, industry = "clinic") => [
            ...allowedFieldsForAction(getConfigByCategory(industry)[name] ?? basicConfigs[name], action, { tenantRole: role }, { categoryName: name, industry, tenantRoleKey: role }),
        ];
    });
    afterAll(() => vi.resetModules());

    it("is added next to core's roles, which stay as they were", async () => {
        const { industryRoleRegistry } = await import("@/data/roles/registry");
        const { buildStandardRoles } = await import("@/data/roles/standardRoles");
        const { withOwnNotifications } = await import("@/data/roles/ownNotifications");
        expect(industryRoleRegistry.clinic).toEqual(withOwnNotifications({ ...buildStandardRoles(["visits", "rooms"]), nurse, headNurse } as unknown as IndustryRoles));
        const { getRoleOptionsForIndustry } = await import("@/data/roles/utils");
        expect(getRoleOptionsForIndustry("clinic")).toContainEqual({ value: "nurse", name: "Nurse" });
        expect(getRoleOptionsForIndustry("system").map(({ value }) => value)).not.toContain("nurse");
    });

    it("does what it lists, with its field limits, and nothing else", () => {
        expect(fields("nurse", "visits", "read")).toEqual(["title", "diagnosis"]);
        expect(fields("nurse", "visits", "update")).toEqual(["title"]);
        expect(fields("nurse", "visits", "create")).toEqual([]);
        for (const action of ACTIONS) expect(fields("nurse", "rooms", action), action).toEqual([]);
        expect(fields("headNurse", "visits", "update")).toEqual(["title"]);
        expect(fields("headNurse", "rooms", "read")).toEqual(["title", "diagnosis"]);
    });

    it("reaches no protected record, no invite, and nothing in another industry", async () => {
        const { expandPermissions, hasAnyPerm } = await import("@moix197/web_auth/src/server/helpers");
        for (const role of ["nurse", "headNurse"]) {
            const held = expandPermissions("clinic", role);
            for (const action of ACTIONS) {
                for (const name of [...Object.keys(PROTECTED_CATEGORIES), "invites"]) {
                    expect(fields(role, name, action), `${role} ${name}:${action}`).toEqual([]);
                    expect(hasAnyPerm(held, [`${name}:${action}`]), `${role} ${name}:${action}`).toBe(false);
                }
                if (action !== "read") for (const name of ["tenants", "userTenants"]) expect(hasAnyPerm(held, [`${name}:${action}`])).toBe(false);
                for (const industry of ["system", "nowhere"]) expect(fields(role, "contacts", action, industry)).toEqual([]);
            }
        }
    });

    it("cannot manage the owner, nor make anyone one", async () => {
        const { assertRoleHierarchy } = await import("@moix197/server-helpers/src/membershipGuard");
        const { industryRoleRegistry } = await import("@/data/roles/registry");
        const roles = industryRoleRegistry.clinic!;
        expect(() => assertRoleHierarchy({ caller: { role: "headNurse" }, target: { role: "owner" }, roles })).toThrow(/higher role/);
        expect(() => assertRoleHierarchy({ caller: { role: "headNurse" }, target: { role: "nurse" }, nextRole: "owner", roles })).toThrow(/higher than your own/);
    });
});

describe("startup stops on a product role", () => {
    it.each([
        ["owner"], ["Owner"], ["member"], ["viewer"], ["user"], ["banned"], ["poweradmin"],
    ])("called %s", async (key) => refuse({ key }).toThrow(/core already uses|lowercase letter/));

    it.each<[string, Partial<ProductRole>, RegExp]>([
        ["with a space in its name", { key: "nurse " }, /letters and digits/],
        ["ranked as the owner", { rank: 100 }, /less than the owner's \(100\)/],
        ["without a real rank", { rank: Number.NaN }, /rank must be/],
        ["with every right", { permissions: ["*"] }, /must look like/],
        ["with one right everywhere", { permissions: ["*:read"] }, /must look like/],
        ["with a part of a right", { permissions: ["visits"] }, /must look like/],
        ["with one field everywhere", { permissions: ["visits.fields:*:read"] }, /must look like/],
        ["with a field right on a protected record", { permissions: ["invoices.fields:notes:update"] }, /may touch "invoices"/],
        ["with invites", { permissions: ["invites:read"] }, /"invites" is not a category/],
        ["with a category that does not exist", { permissions: ["visit:read"] }, /"visit" is not a category/],
        ["with another industry's category", { permissions: ["books:read"] }, /"books" is not a category/],
        ["that changes the workspace", { permissions: ["tenants:*"] }, /"tenants" can only be read/],
        ["that changes one field of the workspace", { permissions: ["tenants.fields:industry:update"] }, /can only be read/],
        ["that manages members", { permissions: ["userTenants:update"] }, /can only be read/],
        ["that sees everything", { globalVisibility: ["*"] }, /must name each category/],
        ["that sees every invoice", { globalVisibility: ["invoices"] }, /may touch "invoices"/],
        ["with fields of a protected record", { fieldPermissions: { transactions: { read: ["amount"] } } }, /may touch "transactions"/],
        ["with fields of members to change", { fieldPermissions: { userTenants: { update: ["role"] } } }, /can only be read/],
        ["with an empty field list, which core reads as no limit", { fieldPermissions: { visits: { update: [] } } }, /cannot be empty/],
        ["with an empty list by parent", { fieldPermissions: { comments: { read: {} } } }, /cannot be empty/],
        ["with an unknown action", { fieldPermissions: { visits: { write: ["title"] } } } as never, /"write" is not an action/],
        ["that inherits the owner", { inherits: ["owner"], permissions: [] }, /through "owner"/],
        ["whose people could not open the dashboard", { permissions: ["visits:read", "tenants:read"] }, /it needs userTenants:read/],
        ["that inherits a role that is not there", { inherits: ["doctor"] }, /"doctor", which is not a role/],
    ])("%s", async (_name, change, message) => refuse(change).toThrow(message));

    it.each(["visits:readOwn", "tenants:readOwn"])("%s: only a membership can be one's own", async (permission) =>
        refuse({ permissions: [permission] }).toThrow(/must look like/));

    it.each(Object.keys(PROTECTED_CATEGORIES))("that may only read %s", async (name) =>
        refuse({ permissions: [`${name}:read`] }).toThrow(`no role of the product may touch "${name}"`));

    it("that inherits a core role with rights it may not have, or for the system or an unknown industry", async () => {
        const { addProductRoles } = await import("@/data/roles/productRoles");
        const { industryRegistry } = await import("@/industries/registry");
        const inheriting = { ...nurse, inherits: ["admin"], permissions: [], fieldPermissions: {} };
        expect(() => addProductRoles({ clinic: writtenRoles }, industryRegistry, { clinic: [inheriting] })).toThrow(/through "admin"/);
        for (const industry of ["system", "nowhere", "constructor"]) await refuse({}, industry).toThrow(/industry of workspaces/);
    });

    it("listed twice", async () => {
        await expect(loadRoles({ clinic: [nurse, { ...nurse, key: "NURSE".toLowerCase() }] })).rejects.toThrow(/used twice/);
    });
});

/** Role names in `access` lists and `allowedRoles` / `roles` of a config. */
function roleNamesIn(value: unknown, key = "", inAccess = false): string[] {
    if (Array.isArray(value)) {
        const isRoleList = inAccess || key === "allowedRoles" || key === "roles";
        return value.flatMap((item) => (typeof item === "string" ? (isRoleList ? [item] : []) : roleNamesIn(item)));
    }
    if (!value || typeof value !== "object") return [];
    return Object.entries(value).flatMap(([name, inner]) => roleNamesIn(inner, name, inAccess || /access$/i.test(name)));
}

it("every role name core's configs mention is one the product cannot take", async () => {
    vi.resetModules();
    Object.assign(m.settings, { industries: undefined });
    Object.assign(m.serverSettings, { roles: undefined });
    const { basicConfigs } = await import("@/data/config/configs");
    const { reservedRoleNames } = await import("@/data/roles/productRoles");
    const { industryRoleRegistry } = await import("@/data/roles/registry");
    const reserved = reservedRoleNames(industryRoleRegistry);
    const mentioned = [...new Set(roleNamesIn(basicConfigs))].filter((name) => name !== "*" && !/[:.]/.test(name));
    expect(mentioned).toEqual(expect.arrayContaining(["owner", "admin"]));
    expect(mentioned.filter((name) => !reserved.has(name.toLowerCase()))).toEqual([]);
});
