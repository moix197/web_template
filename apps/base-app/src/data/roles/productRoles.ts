/**
 * The roles the app adds (`packages/product/server.ts`), next to core's.
 * Server-only. Relative imports: the MCP server loads the registry.
 *
 * What a role may touch is a list of what is allowed, not of what is refused:
 * a category core adds later stays out of reach until it is listed here.
 */
import type { ProductRole } from "@moix197/helpers";
import type { IndustryRegistry } from "../../industries/_core/defineIndustry";
import { isProtectedCategory } from "../../lib/protectedCategories";
import type { IndustryRoles, RoleTemplate } from "./registry";

export type RolesByIndustry = Record<string, IndustryRoles>;

/** What a role may touch: its industry's categories, and rights on core's reserved ones that only some roles have. */
export interface RoleReach {
    readonly own: readonly string[];
    readonly reserved?: Readonly<Record<string, readonly string[]>>;
}

/** Core categories a product role may work with, besides the industry's own. */
const SHARED_CATEGORIES: readonly string[] = [
    "contacts", "comments", "notifications", "memberships", "fileSystem", "filterPresets", "userPreferences",
    "expenses", "expensesModels", "plans", "addons", "applied_addons", "applied_expenses", "applied_plans",
];
/** The workspace, its members and their roles: only core's roles change them. Invites are core's alone. */
const READ_ONLY_CATEGORIES: readonly string[] = ["tenants", "userTenants", "roles"];
/** The dashboard loads these first and stops when they are refused. */
export const NEEDED_PERMISSIONS: readonly string[] = ["tenants:read", "userTenants:read"];
/** Their own membership instead of everyone's: enough for the dashboard. */
const OWN_MEMBERSHIP = "userTenants:readOwn";

/** Account roles and the word for someone without a role: never a workspace role. */
export const ACCOUNT_ROLE_NAMES: readonly string[] = ["user", "banned", "visitor"];
/** Names that mean something in core besides its role sets: account roles and names listed in category configs. */
const OTHER_CORE_NAMES: readonly string[] = [...ACCOUNT_ROLE_NAMES, "admin", "power_admin", "poweradmin"];
/** Core compares names without case, so `Owner` would be `owner`. */
export const ROLE_KEY_PATTERN = /^[a-z][A-Za-z0-9]*$/;
/** `visits:read`, `visits:*`, `visits.fields:title:update`. */
const PERMISSION_PATTERN = /^([A-Za-z][A-Za-z0-9_]*)(?:\.fields:[A-Za-z0-9_.]+)?:(create|read|update|delete|\*)$/;
const ACTIONS: readonly string[] = ["create", "read", "update", "delete"];

/** Every role name of core, lowercased: its configs grant rights to some of them by name. */
export function reservedRoleNames(coreRoles: Readonly<RolesByIndustry>): ReadonlySet<string> {
    const names = Object.values(coreRoles).flatMap((roles) => Object.keys(roles));
    return new Set([...names, ...OTHER_CORE_NAMES].map((name) => name.toLowerCase()));
}

function identityProblem(role: ProductRole, roles: IndustryRoles, reserved: ReadonlySet<string>): string | null {
    if (!ROLE_KEY_PATTERN.test(role.key)) return "the key must be letters and digits, starting with a lowercase letter";
    if (reserved.has(role.key.toLowerCase())) return "core already uses this name";
    if (Object.keys(roles).some((key) => key.toLowerCase() === role.key.toLowerCase())) return "the key is used twice";
    const ownerRank = roles.owner?.rank ?? 0;
    if (!(role.rank > 0 && role.rank < ownerRank)) return `the rank must be more than 0 and less than the owner's (${ownerRank})`;
    return null;
}

function categoryProblem(category: string, action: string, { own, reserved = {} }: RoleReach): string | null {
    const allowed = Object.hasOwn(reserved, category) ? (reserved[category] ?? []) : null;
    if (allowed) return (action === "*" ? ACTIONS : [action]).every((one) => allowed.includes(one)) ? null : `on "${category}" it can only ${allowed.join(", ")}`;
    if (isProtectedCategory(category)) return `no role of the product may touch "${category}"`;
    if (own.includes(category) || SHARED_CATEGORIES.includes(category)) return null;
    if (!READ_ONLY_CATEGORIES.includes(category)) return `"${category}" is not a category its roles can have`;
    return action === "read" ? null : `"${category}" can only be read`;
}

function permissionProblem(permission: string, reach: RoleReach): string | null {
    if (permission === OWN_MEMBERSHIP) return null;
    const [, category, action] = PERMISSION_PATTERN.exec(permission) ?? [];
    if (!category || !action) return `the permission "${permission}" must look like "visits:read"`;
    const onFields = permission.includes(".fields:") && Object.hasOwn(reach.reserved ?? {}, category);
    return onFields ? `use fieldPermissions for fields of "${category}"` : categoryProblem(category, action, reach);
}

const isNameList = (value: unknown): boolean => Array.isArray(value) && value.every((name) => typeof name === "string" && name !== "");

/** In core an empty list means "no limit", which nobody writing `[]` expects. */
function fieldListProblem(list: unknown): string | null {
    const lists = Array.isArray(list) ? [list] : Object.values(list ?? {});
    if (Array.isArray(list) ? list.length === 0 : lists.length === 0) return "a field list cannot be empty";
    return lists.every(isNameList) ? null : "a field list must hold field names";
}

function fieldPermissionsProblem({ fieldPermissions = {} }: Pick<RoleTemplate, "fieldPermissions">, reach: RoleReach): string | null {
    for (const [category, actions] of Object.entries(fieldPermissions)) {
        for (const [action, list] of Object.entries(actions)) {
            if (!ACTIONS.includes(action)) return `"${action}" is not an action`;
            // A field list can grant fields without the category's own permission, so it is checked like one.
            // The usual routes still ask for that permission, except with a list per parent category.
            const problem = categoryProblem(category, action, reach) ?? fieldListProblem(list);
            if (problem) return `fieldPermissions "${category}": ${problem}`;
        }
    }
    return null;
}

export function grantsProblem(role: RoleTemplate, reach: RoleReach, seesAll = false): string | null {
    for (const permission of role.permissions) {
        const problem = permissionProblem(permission, reach);
        if (problem) return problem;
    }
    for (const category of role.globalVisibility ?? []) {
        if (category === "*" && seesAll) continue;
        const problem = category === "*" ? 'globalVisibility must name each category, not "*"' : categoryProblem(category, "read", reach);
        if (problem) return problem;
    }
    return fieldPermissionsProblem(role, reach);
}

/** The role and all it inherits from; throws on a name that is no role of the industry. */
export function withInherited(role: RoleTemplate, roles: IndustryRoles, seen: Set<RoleTemplate> = new Set()): Set<RoleTemplate> {
    if (seen.has(role)) return seen;
    seen.add(role);
    for (const key of role.inherits ?? []) {
        const parent = Object.hasOwn(roles, key) ? roles[key] : undefined;
        if (!parent) throw new Error(`it inherits from "${key}", which is not a role of this industry`);
        withInherited(parent, roles, seen);
    }
    return seen;
}

function assertGrants(role: RoleTemplate, roles: IndustryRoles, own: readonly string[]): void {
    const sources = [...withInherited(role, roles)];
    for (const source of sources) {
        const problem = grantsProblem(source, { own });
        if (problem) throw new Error(source === role ? problem : `through "${source.key}": ${problem}`);
    }
    const holds = (permission: string) => sources.some(({ permissions }) => permissions.includes(permission));
    const missing = NEEDED_PERMISSIONS.filter((needed) => !holds(needed) && !(needed === "userTenants:read" && holds(OWN_MEMBERSHIP)));
    if (missing.length > 0) throw new Error(`it needs ${missing.join(" and ")}, or its people cannot open the dashboard`);
}

function addToIndustry(core: IndustryRoles, added: readonly ProductRole[], own: readonly string[], reserved: ReadonlySet<string>): IndustryRoles {
    const roles = { ...core };
    const named = (role: { key: string }, check: () => void) => {
        try {
            check();
        } catch (error) {
            throw new Error(`role "${role.key}": ${error instanceof Error ? error.message : String(error)}`);
        }
    };
    for (const role of added) {
        named(role, () => {
            const problem = identityProblem(role, roles, reserved);
            if (problem) throw new Error(problem);
        });
        roles[role.key] = role as RoleTemplate;
    }
    // After all are in: a role may inherit from one listed later
    for (const role of added) named(role, () => assertGrants(role as RoleTemplate, roles, own));
    return roles;
}

/** Core's roles plus the product's. Throws, stopping startup, on a role that asks for more than it may have. */
export function addProductRoles(
    coreRoles: Readonly<RolesByIndustry>,
    industries: Pick<IndustryRegistry, "byKey">,
    productRoles: Readonly<Record<string, readonly ProductRole[]>> = {},
): RolesByIndustry {
    const result: RolesByIndustry = { ...coreRoles };
    const reserved = reservedRoleNames(coreRoles);
    for (const [industry, added] of Object.entries(productRoles)) {
        const core = Object.hasOwn(coreRoles, industry) ? coreRoles[industry] : undefined;
        const entry = Object.hasOwn(industries.byKey, industry) ? industries.byKey[industry] : undefined;
        if (industry === "system" || !core || !entry) {
            throw new Error(`packages/product/server.ts, roles "${industry}": roles can only be added to an industry of workspaces`);
        }
        try {
            result[industry] = addToIndustry(core, added, Object.keys(entry.categories), reserved);
        } catch (error) {
            throw new Error(`packages/product/server.ts, roles of "${industry}", ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    return result;
}
