import { getIndustryRoleRegistry } from "@moix197/auth/config";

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
    systemRole?: string | null
): boolean {
    if (!role) return false;

    const seen = new Set<string>();

    // Recursive helper to collect globalVisibility from inheritance chain
    function collectGlobalVisibility(industryKey: string, roleKey: string): string[] {
        // Keyed per industry: tenant "owner" and system "owner" are different roles.
        const seenKey = `${industryKey}:${roleKey}`;
        if (seen.has(seenKey)) return [];
        seen.add(seenKey);

        const registry = getIndustryRoleRegistry()[industryKey];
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
