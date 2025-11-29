import { roleHasAnyGlobalVisibility } from "@moix197/helpers";
import { hasUserMembership } from "@moix197/helpers/src/membershipOperations";

/**
 * Check if user has permission to update item
 *
 * This function implements a multi-layer permission check:
 * 1. Tenant owner bypass - owners always have full access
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
    models: any;
    item: any;
    userRole: string | null | undefined;
    industry: string;
}): Promise<boolean> {
    // Bypass 1: Tenant owner always has full access (registry-based check)
    if (roleHasAnyGlobalVisibility(userRole, industry)) {
        return true;
    }

    // Bypass 2: Item creator always has access to their own items
    if (item?.createdBy && item.createdBy.toString() === userId.toString()) {
        return true;
    }

    // Check if user has membership for this specific item
    return await hasUserMembership(userId, category, itemId, tenantId, models);
}
