import { Types } from "mongoose";

export interface MembershipData {
    scope: string;
    scopeId: Types.ObjectId | string;
    userId: Types.ObjectId | string;
    tenantId: Types.ObjectId | string;
    direct?: boolean;
    taskCount?: number;
}

export interface MembershipQuery {
    userId?: Types.ObjectId | string;
    scope?: string;
    scopeId?: Types.ObjectId | string;
    tenantId: Types.ObjectId | string;
}

/**
 * Create or update a membership record
 */
export async function upsertMembership(
    membershipData: MembershipData,
    models: any,
    increment: number = 1
): Promise<any> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const query = {
        scope: membershipData.scope,
        scopeId: membershipData.scopeId,
        userId: membershipData.userId,
        tenantId: membershipData.tenantId,
    };

    const existingMembership = await MembershipModel.findOne(query);

    if (existingMembership) {
        // Update existing membership
        if (membershipData.direct !== undefined) {
            existingMembership.direct = membershipData.direct;
        }

        // Increment taskCount for inherited memberships
        if (!membershipData.direct && increment > 0) {
            existingMembership.taskCount += increment;
        }

        await existingMembership.save();
        return existingMembership;
    } else {
        // Create new membership
        const newMembership = new MembershipModel({
            scope: membershipData.scope,
            scopeId: membershipData.scopeId,
            userId: membershipData.userId,
            tenantId: membershipData.tenantId,
            direct: membershipData.direct || false,
            taskCount: membershipData.direct ? 0 : increment,
        });

        await newMembership.save();
        return newMembership;
    }
}

/**
 * Remove or decrement a membership record
 */
export async function removeMembership(
    membershipData: MembershipData,
    models: any,
    decrement: number = 1
): Promise<boolean> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const query = {
        scope: membershipData.scope,
        scopeId: membershipData.scopeId,
        userId: membershipData.userId,
        tenantId: membershipData.tenantId,
    };

    const membership = await MembershipModel.findOne(query);
    if (!membership) {
        return false; // Nothing to remove
    }

    // If it's a direct membership, remove it completely
    if (membership.direct && membershipData.direct) {
        await MembershipModel.deleteOne(query);
        return true;
    }

    // If it's inherited, decrement taskCount
    if (!membership.direct) {
        membership.taskCount = Math.max(0, membership.taskCount - decrement);

        // Remove if no more references
        if (membership.taskCount === 0) {
            await MembershipModel.deleteOne(query);
            return true;
        } else {
            await membership.save();
            return false; // Still has references
        }
    }

    return false;
}

/**
 * Get all memberships for a user
 */
export async function getUserMemberships(
    query: MembershipQuery,
    models: any
): Promise<any[]> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const searchQuery: any = {
        tenantId: query.tenantId,
    };

    if (query.userId) {
        searchQuery.userId = query.userId;
    }
    if (query.scope) {
        searchQuery.scope = query.scope;
    }
    if (query.scopeId) {
        searchQuery.scopeId = query.scopeId;
    }

    return await MembershipModel.find(searchQuery);
}

/**
 * Get all memberships for a specific scope (e.g., all users with access to a project)
 */
export async function getScopeMemberships(
    scope: string,
    scopeId: Types.ObjectId | string,
    tenantId: Types.ObjectId | string,
    models: any
): Promise<any[]> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    return await MembershipModel.find({
        scope,
        scopeId,
        tenantId,
    });
}

/**
 * Check if a user has membership (access) to a specific scope
 */
export async function hasUserMembership(
    userId: Types.ObjectId | string,
    scope: string,
    scopeId: Types.ObjectId | string,
    tenantId: Types.ObjectId | string,
    models: any
): Promise<boolean> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const membership = await MembershipModel.findOne({
        userId,
        scope,
        scopeId,
        tenantId,
    });

    return !!membership;
}

/**
 * Get unique user IDs with access to multiple scopes
 */
export async function getUsersWithScopeAccess(
    scopeFilters: Array<{ scope: string; scopeId?: Types.ObjectId | string }>,
    tenantId: Types.ObjectId | string,
    models: any
): Promise<Types.ObjectId[]> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const orConditions = scopeFilters.map(filter => ({
        scope: filter.scope,
        ...(filter.scopeId && { scopeId: filter.scopeId }),
        tenantId,
    }));

    const memberships = await MembershipModel.find({
        $or: orConditions,
    }).distinct('userId');

    return memberships;
}

/**
 * Bulk update memberships for multiple users
 */
export async function bulkUpsertMemberships(
    memberships: MembershipData[],
    models: any,
    increment: number = 1
): Promise<void> {
    for (const membership of memberships) {
        await upsertMembership(membership, models, increment);
    }
}

/**
 * Bulk remove memberships for multiple users
 */
export async function bulkRemoveMemberships(
    memberships: MembershipData[],
    models: any,
    decrement: number = 1
): Promise<void> {
    for (const membership of memberships) {
        await removeMembership(membership, models, decrement);
    }
}

/**
 * Sync memberships by comparing old and new user lists
 * Only removes memberships for users that were unassigned
 */
export async function syncMembershipsForUpdate(
    scope: string,
    scopeId: Types.ObjectId | string,
    tenantId: Types.ObjectId | string,
    oldUserIds: (Types.ObjectId | string)[],
    newUserIds: (Types.ObjectId | string)[],
    models: any,
    isDirect: boolean = false
): Promise<void> {
    // Convert to strings for comparison
    const oldIds = oldUserIds.map(id => id.toString());
    const newIds = newUserIds.map(id => id.toString());

    // Find users that were removed (in old but not in new)
    const removedUserIds = oldIds.filter(oldId => !newIds.includes(oldId));

    // Remove memberships for unassigned users
    for (const userId of removedUserIds) {
        await removeMembership({
            scope,
            scopeId,
            userId,
            tenantId,
            direct: isDirect
        }, models, 1);
    }
}