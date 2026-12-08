import type { UserTenantContext } from "./types/authContext";

/**
 * Asserts that the tenant is not frozen/suspended.
 * Call this after requireUserWithRole in any mutating route. Fails closed:
 * a missing membership or an unpopulated tenant (no `status`) throws too.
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
    const tenant: unknown = userTenant?.tenantId;
    const status = typeof tenant === "object" && tenant !== null ? (tenant as { status?: unknown }).status : undefined;
    // Fail closed: without a populated tenant (`populate: { path: "tenantId" }`)
    // the freeze can't be checked, so the write is refused.
    if (typeof status !== "string") {
        throw new Error("Workspace status could not be verified. Please try again.");
    }
    if (status === "paused") {
        throw new Error(
            "This account is currently frozen. Please contact your system administrator."
        );
    }
}
