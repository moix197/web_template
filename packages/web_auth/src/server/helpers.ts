import { getIndustryRoleRegistry } from "../../config";
import type {
    CategoryAccessConfig,
    FieldList,
    RoleTemplate,
} from "../types";

/** Inherited fieldPermissions: category -> action -> field list. */
type MergedFieldPermissions = Record<string, Record<string, FieldList | undefined>>;

// access.ts
type Action = "create" | "read" | "update" | "delete";

type Roles = {
    systemRole?: string | null; // e.g. "owner" | "user"
    tenantRole?: string | null; // e.g. "owner" | "admin" | "user" | "visitor"
};

type Allowed = readonly string[] | undefined;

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
    configForCategory: CategoryAccessConfig | null | undefined,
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
    configForCategory?: CategoryAccessConfig | null; // config[category]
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
    configForCategory: CategoryAccessConfig | null | undefined,
    action: Action,
    roles: Roles
) {
    const sys = configForCategory?.access?.system?.[action];
    const ten = configForCategory?.access?.tenant?.[action];
    return (
        roleAllowed(ten, roles.tenantRole) || roleAllowed(sys, roles.systemRole)
    );
}

function resolveRoleTemplate(
    industry: string,
    roleKey: string
): RoleTemplate | null {
    const roles: Record<string, RoleTemplate> =
        getIndustryRoleRegistry()[industry] || {};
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

// Wildcards are honored only on the HELD side: "*" matches anything and
// "plans:*" matches "plans:read". A required "*" (or "*:read") is a literal
// that only a held "*" satisfies, so request-derived names can't widen access.
// Every segment is compared ("cat.fields:x:read" has three).
function permMatches(have: string, need: string) {
    if (have === "*") return true;
    const h = have.split(":");
    const n = need.split(":");
    const len = Math.max(h.length, n.length);
    for (let i = 0; i < len; i++) {
        const hs = h[i] ?? "";
        if (hs !== "*" && hs !== (n[i] ?? "")) return false;
    }
    return true;
}

function holds(perms: Set<string>, need: string) {
    for (const have of perms) if (permMatches(have, need)) return true;
    return false;
}

function hasAll(perms: Set<string>, required: string[]) {
    return required.every((req) => holds(perms, req));
}

function hasAny(perms: Set<string>, required: readonly string[]) {
    return required.some((req) => holds(perms, req));
}

// Kept as an alias of hasAny for existing callers.
const hasAnyPerm = hasAny;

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
function mergeFieldLists(
    parentFields: FieldList | undefined,
    childFields: FieldList | undefined
): FieldList | undefined {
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
 * @param industry - Industry key (e.g., "workshop")
 * @param roleKey - Role key (e.g., "admin", "technician")
 * @returns Merged fieldPermissions object or null if none found
 */
function collectInheritedFieldPermissions(
    industry: string,
    roleKey: string
): MergedFieldPermissions | null {
    const seen = new Set<string>();
    const mergedPerms: MergedFieldPermissions = {};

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
                for (const [action, fields] of Object.entries(actions)) {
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

    const fields = getRawFieldGrant(allFieldPerms, category, action);
    if (!fields) return null; // no cap

    // Check if fields is scope-based (object) or simple (array)
    const isArray = Array.isArray(fields);

    if (!isArray && typeof fields === "object") {
        // Scope-based permissions
        if (!parentCategory) {
            // No scope provided - deny access for safety
            return new Set([]);
        }

        // parentCategory is client-supplied: own keys only, so "__proto__" /
        // "constructor" can't resolve to an inherited non-array (500).
        const scopeFields = Object.hasOwn(fields, parentCategory)
            ? fields[parentCategory]
            : undefined;
        if (!Array.isArray(scopeFields)) return new Set([]); // No permission for this scope
        if (scopeFields.includes("*")) return new Set(["*"]); // All fields
        return new Set(scopeFields);
    }

    // Simple array - existing behavior
    if (!isArray) return new Set([]); // malformed grant: fail closed
    if (fields.length === 0) return null; // no cap
    if (fields.includes("*")) return new Set(["*"]); // no cap

    return new Set(fields);
}

function getRawFieldGrant(
    allFieldPerms: MergedFieldPermissions,
    category: string,
    action: string
): FieldList | undefined {
    if (!Object.hasOwn(allFieldPerms, category)) return undefined;
    const actions = allFieldPerms[category];
    if (!actions || typeof actions !== "object") return undefined;
    return Object.hasOwn(actions, action) ? actions[action] : undefined;
}

/**
 * True when the role's registry grant for `category`/`action` is parent-scoped
 * (`fieldPermissions[category][action]` is an object keyed by parent category,
 * e.g. `{ tasks: ["*"] }`). Such a grant only covers children of one concrete
 * parent item, so callers must require and verify that parent.
 */
function isParentScopedGrant(
    industry: string,
    roleKey: string | null | undefined,
    category: string,
    action: Action
): boolean {
    if (!roleKey) return false;
    const allFieldPerms = collectInheritedFieldPermissions(industry, roleKey);
    if (!allFieldPerms) return false;
    const fields = getRawFieldGrant(allFieldPerms, category, action);
    return !!fields && typeof fields === "object" && !Array.isArray(fields);
}

/**
 * Lets someone read their own membership and nobody else's: what the dashboard
 * needs to open. It is not `userTenants:read`, so checks on that still refuse;
 * the list routes pin the query to the caller's row.
 */
const OWN_MEMBERSHIP_PERMISSION = "userTenants:readOwn";

function readsOnlyOwnMembership(perms: Set<string>): boolean {
    return perms.has(OWN_MEMBERSHIP_PERMISSION) && !holds(perms, "userTenants:read");
}

export {
    OWN_MEMBERSHIP_PERMISSION,
    readsOnlyOwnMembership,
    isParentScopedGrant,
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
