import { industryRoleRegistry } from "./registry";

/**
 * Get role options for a specific industry in format for select dropdowns
 * @param industry - The industry key (e.g., "weddings", "gyms", "system")
 * @returns Array of options with value and name properties
 */
export function getRoleOptionsForIndustry(industry: string) {
    const roles = industryRoleRegistry[industry] || {};
    return Object.values(roles).map((role) => ({
        value: role.key,
        name: role.label,
    }));
}
