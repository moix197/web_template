import { getAuthConfig } from "../../config";
import { getSession, signIn } from "next-auth/react";

async function updateSigningCredentials() {
    return await getSession();
    //await signIn("credentials", { redirect: false });
}

// access.ts
type Action = "create" | "read" | "update" | "delete";

type Roles = {
    systemRole?: string | null; // e.g. "owner" | "user"
    tenantRole?: string | null; // e.g. "owner" | "admin" | "user" | "visitor"
};

type Allowed = string[] | undefined;

const norm = (s?: string | null) => (s ?? "").toLowerCase().trim();

function roleAllowed(allowed: Allowed, role?: string | null) {
    if (!allowed || allowed.length === 0) return false;
    const r = norm(role);
    return allowed.includes("*") || allowed.map(norm).includes(r);
}

/**
 * Read allowed roles for this category+action out of your config object.
 * Your category config shape (from your example):
 *   config[category].access.system[action]?: string[]
 *   config[category].access.tenant[action]?: string[]
 */
function resolveAllowedRolesFromConfig(
    configForCategory: any,
    action: Action
): { allowedSystemRoles: string[]; allowedTenantRoles: string[] } {
    const sys = configForCategory?.access?.system?.[action] ?? [];
    const ten = configForCategory?.access?.tenant?.[action] ?? [];
    // Ensure arrays
    return {
        allowedSystemRoles: Array.isArray(sys) ? sys : [],
        allowedTenantRoles: Array.isArray(ten) ? ten : [],
    };
}

/**
 * Decide which allow-lists to use:
 *  - If explicit arrays are provided, use them.
 *  - Else if a config is provided, read from config.
 *  - Else return empty arrays (deny).
 */
function pickAllowedRoles({
    explicitSystem,
    explicitTenant,
    configForCategory,
    action,
}: {
    explicitSystem?: string[]; // from route params
    explicitTenant?: string[]; // from route params
    configForCategory?: any; // config[category]
    action: Action;
}) {
    if (
        (explicitSystem && explicitSystem.length) ||
        (explicitTenant && explicitTenant.length)
    ) {
        return {
            allowedSystemRoles: explicitSystem ?? [],
            allowedTenantRoles: explicitTenant ?? [],
        };
    }
    if (configForCategory) {
        return resolveAllowedRolesFromConfig(configForCategory, action);
    }
    return { allowedSystemRoles: [], allowedTenantRoles: [] };
}

function canDoCategory(
    configForCategory: any,
    action: "read" | "update",
    roles: Roles
) {
    const sys = configForCategory?.access?.system?.[action] as
        | string[]
        | undefined;
    const ten = configForCategory?.access?.tenant?.[action] as
        | string[]
        | undefined;
    return (
        roleAllowed(ten, roles.tenantRole) || roleAllowed(sys, roles.systemRole)
    );
}

interface RoleTemplate {
    inherits?: string[];
    permissions: string[];
    fieldPermissions?: Record<string, unknown>;
}

function resolveRoleTemplate(
    industry: string,
    roleKey: string
): RoleTemplate | null {
    const config = getAuthConfig();
    const roles: Record<string, RoleTemplate> =
        config.industryRoleRegistry[industry] || {};
    return roles[roleKey] || null;
}

function expandPermissions(
    industry: string,
    roleKey: string | null | undefined
): Set<string> {
    const seen = new Set<string>();
    const perms = new Set<string>();

    function addRole(key: string) {
        if (seen.has(key)) return;
        seen.add(key);
        const tpl = resolveRoleTemplate(industry, key);
        if (!tpl) return;
        tpl.inherits?.forEach(addRole);
        tpl.permissions.forEach((p) => perms.add(p));
    }

    // A missing role resolves to no template, hence no permissions
    if (roleKey) addRole(roleKey);
    return perms;
}

// wildcard match: "plans:*" matches "plans:read", "plans:update"
function matches(perm: string, required: string) {
    if (perm === "*" || required === "*") return true;
    const [a1, a2 = ""] = perm.split(":");
    const [b1, b2 = ""] = required.split(":");
    return (
        (a1 === b1 || a1 === "*" || b1 === "*") &&
        (a2 === b2 || a2 === "*" || b2 === "*")
    );
}

function hasAll(perms: Set<string>, required: string[]) {
    return required.every((req) =>
        Array.from(perms).some((p) => matches(p, req))
    );
}

function hasAny(perms: Set<string>, required: string[]) {
    return required.some((req) =>
        Array.from(perms).some((p) => matches(p, req))
    );
}

function hasAnyPerm(perms: Set<string>, candidates: string[]) {
    const matches = (have: string, need: string) => {
        if (have === "*" || need === "*") return true;
        const [h1, h2 = ""] = have.split(":");
        const [n1, n2 = ""] = need.split(":");
        const segOk = (a: string, b: string) =>
            a === b || a === "*";
        return segOk(h1, n1) && segOk(h2, n2);
    };
    return candidates.some((need) =>
        [...perms].some((have) => matches(have, need))
    );
}

/**
 * Check all category-level CRUD permissions in a single pass
 * More efficient than calling hasAnyPerm 4 times
 * @returns Object with boolean flags for each CRUD action
 */
function getCategoryPermissions(
    userPermissions: Set<string>,
    categoryName: string
): { read: boolean; update: boolean; create: boolean; delete: boolean } {
    let read = false,
        update = false,
        create = false,
        deleteP = false;

    for (const perm of userPermissions) {
        // Global wildcard grants everything
        if (perm === "*" || perm === `${categoryName}:*`) {
            return { read: true, update: true, create: true, delete: true };
        }

        // Check specific permissions
        if (perm === `${categoryName}:read`) read = true;
        if (perm === `${categoryName}:update`) update = true;
        if (perm === `${categoryName}:create`) create = true;
        if (perm === `${categoryName}:delete`) deleteP = true;
    }

    return { read, update, create, delete: deleteP };
}

/**
 * Merges two field lists (handles both array and scope-based object formats)
 * Child field list overrides parent (no merging)
 *
 * @param parentFields - Field list from parent role
 * @param childFields - Field list from child role
 * @returns The child field list if defined, otherwise parent field list
 */
function mergeFieldLists(parentFields: any, childFields: any): any {
    // If child is defined, it completely overrides parent
    if (childFields !== undefined) {
        return childFields;
    }
    return parentFields;
}

/**
 * Recursively collects fieldPermissions from role inheritance chain
 * Merges permissions from parent roles, with child roles overriding parents
 *
 * @param industry - Industry key (e.g., "weddings", "gyms")
 * @param roleKey - Role key (e.g., "powerAdmin", "videographer")
 * @returns Merged fieldPermissions object or null if none found
 */
function collectInheritedFieldPermissions(
    industry: string,
    roleKey: string
): any | null {
    const seen = new Set<string>();
    const mergedPerms: any = {};

    function addRolePerms(key: string) {
        if (seen.has(key)) return;
        seen.add(key);

        const tpl = resolveRoleTemplate(industry, key);
        if (!tpl) return;

        // Process parent roles FIRST (so child can override)
        tpl.inherits?.forEach(addRolePerms);

        // Merge this role's fieldPermissions
        if (tpl.fieldPermissions) {
            for (const [category, actions] of Object.entries(tpl.fieldPermissions)) {
                if (!mergedPerms[category]) {
                    mergedPerms[category] = {};
                }

                // Merge each action's field list
                for (const [action, fields] of Object.entries(actions as any)) {
                    mergedPerms[category][action] = mergeFieldLists(
                        mergedPerms[category][action],
                        fields
                    );
                }
            }
        }
    }

    addRolePerms(roleKey);
    return Object.keys(mergedPerms).length > 0 ? mergedPerms : null;
}

function getFieldWhitelist(
    industry: string,
    roleKey: string | null | undefined,
    category: string,
    action: "read" | "update" | "create" | "delete",
    parentCategory?: string  // ← Scope/parent category for scope-based permissions
): Set<string> | null {
    if (!roleKey) return null;

    // ✓ NEW: Collect fieldPermissions from inheritance chain
    const allFieldPerms = collectInheritedFieldPermissions(industry, roleKey);

    if (!allFieldPerms) return null;

    const fields = allFieldPerms[category]?.[action];
    if (!fields) return null; // no cap

    // Check if fields is scope-based (object) or simple (array)
    const isArray = Array.isArray(fields);

    if (!isArray && typeof fields === "object") {
        // Scope-based permissions
        if (!parentCategory) {
            // No scope provided - deny access for safety
            return new Set([]);
        }

        const scopeFields = (fields as Record<string, string[] | ["*"]>)[parentCategory];
        if (!scopeFields) return new Set([]); // No permission for this scope
        if (scopeFields.includes("*")) return new Set(["*"]); // All fields
        return new Set(scopeFields);
    }

    // Simple array - existing behavior
    if (fields.length === 0) return null; // no cap
    if (fields.includes("*" as any)) return new Set(["*"]); // no cap

    return new Set(fields as string[]);
}

export {
    updateSigningCredentials,
    pickAllowedRoles,
    resolveAllowedRolesFromConfig,
    roleAllowed,
    canDoCategory,
    resolveRoleTemplate,
    getFieldWhitelist,
    getCategoryPermissions,
    expandPermissions,
    hasAnyPerm,
    hasAll,
    hasAny,
    type Roles,
    type Action,
};
