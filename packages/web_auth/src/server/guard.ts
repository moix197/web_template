import { config, getAuthConfig } from "../../config";
import { getToken } from "next-auth/jwt";
import {
    Action,
    canDoCategory,
    expandPermissions,
    getFieldWhitelist,
    hasAll,
    hasAnyPerm,
    pickAllowedRoles,
    roleAllowed,
    Roles,
} from "./helpers";

type RequireParams = {
    req: Request;

    // OPTION A: old way (explicit arrays)
    allowedSystemRoles?: string[];
    allowedTenantRoles?: string[];
    requiredPermissions?: string[];

    // OPTION B: config-driven (pass your per-category config and action)
    configsForCategory?: any; // e.g., activeTenantConfigs[category]
    action?: Action; // "create" | "read" | "update" | "delete"

    // membership lookup
    category: string; // typically "userTenants"
    models?: any;
    data?: { tenantId?: string }; // expect tenantId here
    secret?: string;
    populate?: any;
    checkIfItemExistsOnDb?: (args: any) => Promise<any>; // injected to keep this util pure
};

async function requireUserWithRole({
    req,
    allowedSystemRoles = [],
    allowedTenantRoles = [],
    requiredPermissions,
    configsForCategory = config.basicConfigs,
    action = "read",
    category,
    models = config.basicModels,
    data,
    secret = config.secret,
    populate,
    checkIfItemExistsOnDb = config?.checkIfItemExistsOnDb, // pass your config.checkIfItemExistsOnDb here
}: RequireParams) {
    const token: any = await getToken({ req: req as any, secret });
    const systemRole = token?.role ?? null;

    // Decide allow-lists (explicit wins; else config; else empty)
    const { allowedSystemRoles: sysAllowed, allowedTenantRoles: tenAllowed } =
        pickAllowedRoles({
            explicitSystem: allowedSystemRoles,
            explicitTenant: allowedTenantRoles,
            configForCategory: configsForCategory[category],
            action,
        });

    // -------- System role gate (if configured) --------
    console.log("sysAllowed", sysAllowed);
    console.log("systemRole", systemRole);
    if (sysAllowed.length > 0 && !roleAllowed(sysAllowed, systemRole)) {
        throw new Error("You don't have the required system permissions.");
    }

    // If no tenant allow-list given, we stop here (system-only access).
    // If tenant list is provided, we must validate tenant membership and role.
    // Look up this user's membership for the tenant

    let userTenant: any = null;
    let tenantRole: string | null = null;

    if (tenAllowed.length > 0 || requiredPermissions?.length > 0) {
        userTenant = await checkIfItemExistsOnDb({
            category: "userTenants",
            models,
            data: { ...data, userId: token?.id },
            populate,
        });
    }

    if (tenAllowed.length > 0) {
        const tid = data?.tenantId;
        if (typeof tid !== "string" || !tid) {
            throw new Error(
                "We could not find the workspace related to this user.",
            );
        }

        if (!checkIfItemExistsOnDb) {
            throw new Error(
                "Server misconfiguration: missing checkIfItemExistsOnDb.",
            );
        }

        tenantRole = userTenant?.role ?? null;

        if (
            tenAllowed.length > 0 &&
            !roleAllowed(tenAllowed, tenantRole) &&
            !requiredPermissions?.length
        ) {
            throw new Error(
                "You don't have the required permissions in this workspace.",
            );
        }
    }

    if (requiredPermissions?.length) {
        const industry = userTenant?.tenantId?.industry;
        if (!industry)
            throw new Error("Missing industry for permission check.");
        const roleKey = userTenant?.role; // from your membership
        const permSet = expandPermissions(industry, roleKey);

        if (!hasAll(permSet, requiredPermissions)) {
            // Before throwing error, check if user has scope-based field permissions
            // Extract category from permission (e.g., "comments:read" -> "comments")
            const categoryMatch = requiredPermissions[0]?.match(/^([^:]+):/);
            const category = categoryMatch?.[1];

            if (category) {
                const authConfig = getAuthConfig();
                const roleTemplate =
                    authConfig.industryRoleRegistry[industry]?.[roleKey];
                const fieldPermsForCategory =
                    roleTemplate?.fieldPermissions?.[category]?.[action];

                // If user has scope-based field permissions (object format), allow request to continue
                // The actual field restrictions will be enforced by allowedFieldsForAction
                if (
                    fieldPermsForCategory &&
                    typeof fieldPermsForCategory === "object" &&
                    !Array.isArray(fieldPermsForCategory)
                ) {
                    // Scope-based permissions exist (e.g., { tasks: ["*"], projects: [] })
                    // Security is maintained by allowedFieldsForAction which checks actual scope access
                    return {
                        userToken: token,
                        userTenant,
                        roles: { systemRole, tenantRole },
                        enforced: {
                            system: sysAllowed,
                            tenant: tenAllowed,
                            action,
                        },
                    };
                }
            }

            throw new Error(
                "You don't have the required permissions to perform that action",
            );
        }
    }

    return {
        userToken: token,
        userTenant,
        roles: { systemRole, tenantRole },
        enforced: { system: sysAllowed, tenant: tenAllowed, action },
    };
}

/**
 * Returns a Set of field names the user can act on for `action`.
 * If a field lacks `access[action]`, it inherits the category access (canDoCategory).
 */

function allowedFieldsForAction(
    configForCategory: any,
    action: Action,
    roles: Roles,
    opts: {
        categoryName: string;
        industry: string;
        tenantRoleKey?: string | null;
        parentCategory?: string; // ← NEW: scope/parent category for scope-based permissions
    },
) {
    const { categoryName, industry, tenantRoleKey, parentCategory } = opts;

    // Skip role validation for categories configured to allow it
    // Use case: tenant/workspace creation, user self-registration
    if (action === "create" && configForCategory?.skipRoleCheckForCreate) {
        const formValues = configForCategory?.forms?.[action]?.values ?? [];
        return new Set(formValues.map((f: any) => f.name));
    }

    // Check category-level permission first

    const perms = expandPermissions(industry, tenantRoleKey);
    const hasCategoryPermission = hasAnyPerm(perms, [
        `${categoryName}:${action}`,
        `${categoryName}:*`,
        `*`,
    ]);

    // Check for scope-based field permissions before denying
    // This allows field permissions to grant access even without category-level permission
    const scopeFieldCap = getFieldWhitelist(
        industry,
        tenantRoleKey,
        categoryName,
        action,
        parentCategory,
    );

    const hasScopePermissions =
        scopeFieldCap !== null && scopeFieldCap.size > 0;

    // Allow access if EITHER category permission OR scope-based field permissions exist

    if (!hasCategoryPermission && !hasScopePermissions) {
        return new Set<string>();
    }

    const formValues = configForCategory?.forms?.[action]?.values ?? [];
    const base = new Set<string>();

    for (const formValue of formValues) {
        const fieldRoleList = formValue?.access?.[action] as
            | string[]
            | undefined;
        const explicitPerms = formValue?.access?.[`${action}Perms` as const] as
            | string[]
            | undefined;

        const cfgPass = fieldRoleList
            ? roleAllowed(fieldRoleList, roles.tenantRole)
            : canDoCategory(
                  configForCategory,
                  action as "read" | "update",
                  roles,
              );

        const implicitPerms = [
            `${categoryName}.fields:${formValue.name}:${action}`,
            `${categoryName}.fields:${formValue.name}:*`,
            `${categoryName}:${action}`,
            `${categoryName}:*`,
            `*`,
        ];
        const permPass = hasAnyPerm(
            perms,
            explicitPerms?.length ? explicitPerms : implicitPerms,
        );

        if (cfgPass || permPass) base.add(formValue.name);
    }

    // Optional virtual toggle
    if (
        action === "update" &&
        configForCategory?.forms?.update?.hasSepareteActivationToggle
    ) {
        const togRoles =
            configForCategory?.forms?.update?.activationAccess?.update ??
            configForCategory?.access?.tenant?.update ??
            [];

        const rolePass = roleAllowed(togRoles, roles.tenantRole);
        const permPass = hasAnyPerm(perms, [
            `${categoryName}.fields:isActive:update`,
            `${categoryName}.fields:isActive:*`,
            `${categoryName}:${action}`,
            `${categoryName}:*`,
            `*`,
        ]);
        if (rolePass || permPass) base.add("isActive");
    }

    // --- APPLY FIELD CAP (whitelist) from registry ---

    const cap = getFieldWhitelist(
        industry,
        tenantRoleKey,
        categoryName,
        action,
        parentCategory, // ← NEW: Pass parentCategory for scope-based permissions
    );

    if (!cap || cap.has("*")) return base; // no cap

    // intersect
    const out = new Set<string>();
    for (const name of base) if (cap.has(name)) out.add(name);

    return out;
}

/**
 * Checks if user has permission to delete an item.
 * For scope-based categories (like comments), checks field-level delete restrictions.
 *
 * @throws Error if user doesn't have permission to delete
 */
function requireDeletePermission(
    categoryConfig: any,
    opts: {
        categoryName: string;
        industry: string;
        tenantRoleKey?: string | null;
        parentCategory?: string; // For scope-based categories
    },
): void {
    const { categoryName, industry, tenantRoleKey, parentCategory } = opts;

    // Check category-level delete permission
    const perms = expandPermissions(industry, tenantRoleKey);
    const hasCategoryPermission = hasAnyPerm(perms, [
        `${categoryName}:delete`,
        `${categoryName}:*`,
        `*`,
    ]);

    if (!hasCategoryPermission) {
        throw new Error("You don't have permission to delete this item");
    }

    // For scope-based categories, check field-level restrictions
    if (categoryConfig?.data?.scope === "related" && parentCategory) {
        const cap = getFieldWhitelist(
            industry,
            tenantRoleKey,
            categoryName,
            "delete",
            parentCategory,
        );

        // If cap is explicitly empty Set, deny delete
        // null = no restrictions (allow), Set([]) = explicit deny, Set([...]) = allow
        if (cap !== null && cap.size === 0) {
            throw new Error("You don't have permission to delete this item");
        }
    }
}

export { requireUserWithRole, allowedFieldsForAction, requireDeletePermission };
