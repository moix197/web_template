import type { UserTenantContext } from "./types/authContext";

/**
 * Asserts that the tenant is not frozen/suspended.
 * Call this after requireUserWithRole in any mutating route.
 *
 * @param userTenant - The populated userTenant from requireUserWithRole
 * @param category - Optional: the category being operated on
 * @param skipCategories - Optional: categories that bypass the frozen check
 */
export function assertTenantActive(
    userTenant: UserTenantContext | null | undefined,
    category?: string,
    skipCategories?: string[]
): void {
    if (category && skipCategories?.includes(category)) return;
    const status = userTenant?.tenantId?.status;
    if (status === "paused") {
        throw new Error(
            "This account is currently frozen. Please contact your system administrator."
        );
    }
}
