import { roleHasGlobalVisibilityForCategory } from "@moix197/helpers";
import { hasUserMembership } from "@moix197/helpers/src/membershipOperations";
import { idToString } from "@moix197/helpers/src/objectId";
import type { ModelRegistry } from "@moix197/helpers/src/types/modelTypes";

/** The stored item being updated (fields this check reads). */
export type MembershipCheckItem = {
    _id?: unknown;
    tenantId?: unknown;
    createdBy?: unknown;
    [field: string]: unknown;
};

/** Tenant that owns `item`; a `tenants` doc is owned by itself. */
function getItemTenantId(
    item: MembershipCheckItem | null | undefined,
    category: string,
): string | undefined {
    return idToString(category === "tenants" ? item?._id : item?.tenantId);
}

/**
 * Check if user has permission to update item
 *
 * This function implements a multi-layer permission check:
 * 0. Tenant match - the item must belong to `tenantId` (no bypass skips this)
 * 1. Global visibility bypass - the role sees every item of this category
 * 2. Item creator bypass - creators always have access to their items
 * 3. Membership check - user must have membership to the item
 *
 * Used by requireMembershipToUpdate config flag to enforce
 * membership-based write permissions while allowing read access
 * via visibility rules.
 *
 * @param userId - The userTenant._id of the user attempting the update
 * @param category - The category being updated (e.g., "tasks", "projects")
 * @param itemId - The _id of the specific item being updated
 * @param tenantId - The tenant._id for the workspace
 * @param models - Mongoose models object
 * @param item - The current item document (for checking createdBy)
 * @param userRole - The user's role in the tenant (e.g., "owner", "videographer")
 * @param industry - The tenant's industry (e.g., "weddings", "gyms", "system")
 * @returns true if user can update, false otherwise
 */
export async function checkUpdatePermission({
    userId,
    category,
    itemId,
    tenantId,
    models,
    item,
    userRole,
    industry,
}: {
    userId: string;
    category: string;
    itemId: string;
    tenantId: string;
    models: ModelRegistry;
    item: MembershipCheckItem | null | undefined;
    userRole: string | null | undefined;
    industry: string;
}): Promise<boolean> {
    // An owner of tenant A must not pass the owner bypass for tenant B's item.
    const itemTenantId = getItemTenantId(item, category);
    if (!itemTenantId || itemTenantId !== idToString(tenantId)) {
        return false;
    }

    // Bypass 1: the role has `globalVisibility` for this category (owners: all)
    if (roleHasGlobalVisibilityForCategory(userRole, industry, category)) {
        return true;
    }

    // Bypass 2: Item creator always has access to their own items
    if (item?.createdBy && item.createdBy.toString() === userId.toString()) {
        return true;
    }

    // Check if user has membership for this specific item
    return await hasUserMembership(userId, category, itemId, tenantId, models);
}
