/**
 * The whole role set of a product industry (`roleSets` in
 * `packages/product/server.ts`), in place of core's three roles. Server-only.
 *
 * Only two names reach what core reserves: `owner` (with whoever inherits it)
 * and `admin`. Any other role keeps the limits of an added role. The system
 * industry's owner is core's alone.
 */
import type { ProductRole } from "@moix197/helpers";
import type { IndustryRegistry } from "../../industries/_core/defineIndustry";
import { ACCOUNT_ROLE_NAMES, grantsProblem, NEEDED_PERMISSIONS, ROLE_KEY_PATTERN, withInherited, type RoleReach, type RolesByIndustry } from "./productRoles";
import type { FieldPermissions, IndustryRoles, RoleTemplate } from "./registry";
import { OWNER_FIELD_LIMITS } from "./standardRoles";

const ALL = ["create", "read", "update", "delete"];
const MEMBERS_AND_WORKSPACE = { invites: ALL, subscriptions: ALL, userTenants: ALL, roles: ["read"], discardedEmails: ["read"] };

/** Never here: deleting the workspace, accounts, history, jobs, transactions. */
const OWNER_RIGHTS: RoleReach["reserved"] = {
    ...MEMBERS_AND_WORKSPACE,
    tenants: ["create", "read", "update"],
    invoices: ALL,
    merchantAccounts: ALL,
    checkoutSessions: ALL,
    emailIntegrations: ALL,
    incomingEmails: ["read", "update"],
    aiEmailDrafts: ALL,
    aiContexts: ALL,
};
const ADMIN_RIGHTS: RoleReach["reserved"] = {
    ...MEMBERS_AND_WORKSPACE,
    tenants: ["read", "update"],
    incomingEmails: ["read"],
    aiEmailDrafts: ["read", "update"],
    aiContexts: ["read", "update"],
};
const OWNER_RANK = 100;

function identityProblem({ key, rank }: ProductRole, roles: IndustryRoles): string | null {
    if (!ROLE_KEY_PATTERN.test(key)) return "the key must be letters and digits, starting with a lowercase letter";
    if (ACCOUNT_ROLE_NAMES.includes(key.toLowerCase())) return "core uses this name for accounts";
    if (Object.keys(roles).some((other) => other.toLowerCase() === key.toLowerCase())) return "the key is used twice";
    // `Admin` or `OWNER` could pass for the real one: core compares names without case.
    if (["owner", "admin"].includes(key.toLowerCase()) && key !== key.toLowerCase()) return `write it "${key.toLowerCase()}"`;
    if (key === "owner") return rank === OWNER_RANK ? null : `the owner's rank must be ${OWNER_RANK}`;
    return rank >= 0 && rank < OWNER_RANK ? null : `the rank must be from 0 to less than the owner's (${OWNER_RANK})`;
}

/** What the email pipeline wrote is not a person's to change, not even the owner's. */
function emailLimitProblem({ permissions, fieldPermissions = {} }: RoleTemplate): string | null {
    for (const [category, limits] of Object.entries(OWNER_FIELD_LIMITS)) {
        const update = (fieldPermissions as FieldPermissions)[category]?.update;
        const changes = permissions.some((permission) => permission === `${category}:update` || permission === `${category}:*`);
        const within = Array.isArray(update) && update.every((field) => limits.update.includes(field));
        if ((changes || update) && !within) return `fieldPermissions "${category}": update must be within ${limits.update.join(", ")}`;
    }
    return null;
}

function assertRole(role: RoleTemplate, roles: IndustryRoles, own: readonly string[]): void {
    const sources = [...withInherited(role, roles)];
    const isOwner = sources.some(({ key }) => key === "owner");
    const reserved = isOwner ? OWNER_RIGHTS : role.key === "admin" ? ADMIN_RIGHTS : undefined;
    for (const source of sources) {
        const problem = grantsProblem(source, { own, reserved }, reserved !== undefined) ?? emailLimitProblem(source);
        if (problem) throw new Error(source === role ? problem : `through "${source.key}": ${problem}`);
    }
}

function buildSet(listed: readonly ProductRole[], own: readonly string[]): IndustryRoles {
    const roles: IndustryRoles = {};
    const named = (key: string, check: () => void) => {
        try {
            check();
        } catch (error) {
            throw new Error(`role "${key}": ${error instanceof Error ? error.message : String(error)}`);
        }
    };
    for (const role of listed) {
        const problem = identityProblem(role, roles);
        if (problem) throw new Error(`role "${role.key}": ${problem}`);
        roles[role.key] = role as RoleTemplate;
    }
    // After all are in: a role may inherit from one listed later
    for (const role of Object.values(roles)) named(role.key, () => assertRole(role, roles, own));
    const missing = NEEDED_PERMISSIONS.filter((needed) => !roles.owner?.permissions.includes(needed));
    if (missing.length > 0) throw new Error(`it needs an "owner" with ${missing.join(" and ")}, or nobody can open the dashboard`);
    return roles;
}

/** The sets by industry. Throws, stopping startup, on one that asks for more than core allows. */
export function buildProductRoleSets(
    sets: Readonly<Record<string, readonly ProductRole[]>> = {},
    industries: Pick<IndustryRegistry, "byKey">,
    coreRoles: Readonly<RolesByIndustry>,
): RolesByIndustry {
    return Object.fromEntries(Object.entries(sets).map(([industry, listed]) => {
        const entry = Object.hasOwn(industries.byKey, industry) ? industries.byKey[industry] : undefined;
        try {
            if (!entry || Object.hasOwn(coreRoles, industry)) throw new Error("it is not an industry of the product");
            if (entry.roles !== "custom") throw new Error('settings.ts must say roles: "custom" for this industry');
            return [industry, buildSet(listed, Object.keys(entry.categories))];
        } catch (error) {
            throw new Error(`packages/product/server.ts, roleSets of "${industry}", ${error instanceof Error ? error.message : String(error)}`);
        }
    }));
}
