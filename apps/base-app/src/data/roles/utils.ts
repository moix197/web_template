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

/**
 * Resolver for dynamic select option sources, passed to
 * validateValuesFromDataModelAndReturnOnlyValidOnes so "roles" fields only
 * accept role keys of the tenant's industry. Other sources stay unresolved.
 */
export function buildOptionsResolver(industry: string | undefined) {
    return (source: string) =>
        source === "roles" ? getRoleOptionsForIndustry(industry ?? "") : undefined;
}
