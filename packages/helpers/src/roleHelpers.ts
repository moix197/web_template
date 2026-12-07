import { getAuthConfig } from "@moix197/auth/config";

/**
 * Check if a role has global visibility for a specific category
 * Supports role inheritance and wildcard ["*"]
 *
 * @param role - User's tenant role (e.g., "owner", "admin")
 * @param industry - Tenant industry (e.g., "weddings", "gyms")
 * @param category - Category to check (e.g., "projects", "tasks")
 * @param systemRole - Optional system-level role fallback
 * @returns true if role can see all items in this category
 */
export function roleHasGlobalVisibilityForCategory(
    role: string | null | undefined,
    industry: string,
    category: string,
    systemRole?: string
): boolean {
    if (!role) return false;

    const config = getAuthConfig();
    const seen = new Set<string>();

    // Recursive helper to collect globalVisibility from inheritance chain
    function collectGlobalVisibility(industryKey: string, roleKey: string): string[] {
        if (seen.has(roleKey)) return [];
        seen.add(roleKey);

        const registry = config.industryRoleRegistry[industryKey];
        const roleTemplate = registry?.[roleKey];

        if (!roleTemplate) return [];

        const collected: string[] = [];

        // Process parent roles first (inheritance)
        if (roleTemplate.inherits) {
            for (const parentRole of roleTemplate.inherits) {
                collected.push(...collectGlobalVisibility(industryKey, parentRole));
            }
        }

        // Add this role's globalVisibility (child overrides parent)
        if (roleTemplate.globalVisibility) {
            return roleTemplate.globalVisibility; // Child completely overrides
        }

        return collected;
    }

    // Check tenant role first
    const tenantGlobalVisibility = collectGlobalVisibility(industry, role);
    if (tenantGlobalVisibility.includes("*") || tenantGlobalVisibility.includes(category)) {
        return true;
    }

    // Check system role as fallback
    if (systemRole) {
        const systemGlobalVisibility = collectGlobalVisibility("system", systemRole);
        if (systemGlobalVisibility.includes("*") || systemGlobalVisibility.includes(category)) {
            return true;
        }
    }

    return false;
}

/**
 * Check if a role has global visibility in ANY category
 * Used for general "is tenant owner" checks
 *
 * @param role - User's tenant role (e.g., "owner", "admin")
 * @param industry - Tenant industry (e.g., "weddings", "gyms")
 * @param systemRole - Optional system-level role fallback
 * @returns true if role has any global visibility
 */
export function roleHasAnyGlobalVisibility(
    role: string | null | undefined,
    industry: string,
    systemRole?: string
): boolean {
    if (!role) return false;

    const config = getAuthConfig();
    const seen = new Set<string>();

    function hasAnyGlobal(industryKey: string, roleKey: string): boolean {
        if (seen.has(roleKey)) return false;
        seen.add(roleKey);

        const registry = config.industryRoleRegistry[industryKey];
        const roleTemplate = registry?.[roleKey];

        if (!roleTemplate) return false;

        // Check parents first
        if (roleTemplate.inherits) {
            for (const parentRole of roleTemplate.inherits) {
                if (hasAnyGlobal(industryKey, parentRole)) return true;
            }
        }

        // Check this role
        // `!!`: a role without globalVisibility must answer false, not undefined.
        return !!roleTemplate.globalVisibility && roleTemplate.globalVisibility.length > 0;
    }

    return hasAnyGlobal(industry, role) ||
           (systemRole ? hasAnyGlobal("system", systemRole) : false);
}
