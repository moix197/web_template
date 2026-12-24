import { readProperty } from "./propertyAccess";
import type { DataRecord, IdLike, MongoFilter } from "./types/dataTypes";
import type { UserTenantRecord } from "./types/authTypes";
import type {
    MembershipDocument,
    MembershipModel,
    MembershipUserDisplay,
    ModelRegistry,
} from "./types/modelTypes";

export interface MembershipData {
    scope: string;
    scopeId: IdLike;
    userTenantId: IdLike;
    tenantId: IdLike;
    direct?: boolean;
    taskCount?: number;
    userDisplay?: MembershipUserDisplay;
    role?: string;
}

export interface MembershipQuery {
    userTenantId?: IdLike;
    scope?: string;
    scopeId?: IdLike;
    tenantId: IdLike;
}

/** A document whose assignees/owner/createdBy grant direct memberships. */
export type MembershipSourceDocument = {
    _id: IdLike;
    tenantId: IdLike;
    assignees?: Array<{
        subjectId: IdLike;
        subjectModel?: string;
        display?: unknown;
    }>;
    owner?: IdLike;
    createdBy?: IdLike;
    [field: string]: unknown;
};

/**
 * A stored row as the lifecycle routes hand it to access mirroring. `tenantId`
 * is optional: rows of tenant-less categories (`tenants`) have none.
 */
export type StoredMembershipSource = Omit<MembershipSourceDocument, "tenantId"> & {
    tenantId?: IdLike | null;
};

/**
 * A stored row (e.g. the create lifecycle's inserted document) as a membership
 * source. Only `_id` is required, and every stored document has one; like
 * other caller-declared rows, the remaining fields are the stored schema shape.
 */
export function isMembershipSourceDocument(doc: DataRecord): doc is StoredMembershipSource {
    const id = doc._id;
    return typeof id === "string" || (typeof id === "object" && id !== null);
}

/** A row that carries the tenant its memberships must be written under. */
export function hasMembershipTenant(doc: StoredMembershipSource): doc is MembershipSourceDocument {
    return doc.tenantId != null && String(doc.tenantId) !== "";
}

/** The stored-membership fields mirroring reads. */
export type MirrorSourceMembership = Pick<
    MembershipDocument,
    "scope" | "scopeId" | "userTenantId" | "tenantId"
>;

/** Category config slice declaring access mirroring targets. */
export interface MirroringScopeConfig {
    readonly accessMirroring?: {
        readonly enabled?: boolean;
        readonly targets?: ReadonlyArray<{
            readonly category: string;
            readonly strategy?: "direct" | "indirect";
            readonly relationField?: string;
            readonly matchField?: string;
        }>;
    };
}

/**
 * Fetch user display data using existing CRUD helper
 */
async function fetchUserDisplay(
    userTenantId: IdLike,
    models: ModelRegistry
): Promise<MembershipUserDisplay | undefined> {
    const { checkIfItemExistsOnDb } = await import("@moix197/db/server");

    // Narrowed to the one model the lookup reads; a missing model throws the
    // TypeError the lookup's own `model.findOne(...)` call did.
    const userTenants = models.userTenants;
    if (!userTenants) {
        throw new TypeError("Cannot read properties of undefined (reading 'findOne')");
    }
    const userTenant = await checkIfItemExistsOnDb<Pick<UserTenantRecord, "display">>({
        category: "userTenants",
        data: { _id: userTenantId },
        models: { userTenants },
        skipNotFound: true,
    });

    if (userTenant?.display) {
        return {
            name: userTenant.display.name,
            email: userTenant.display.email,
        };
    }

    return undefined;
}

/**
 * Create or update a membership record
 */
export async function upsertMembership(
    membershipData: MembershipData,
    models: ModelRegistry,
    increment: number = 1
): Promise<MembershipDocument> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const query = {
        scope: membershipData.scope,
        scopeId: membershipData.scopeId,
        userTenantId: membershipData.userTenantId,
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

        // Update userDisplay if provided or if missing
        if (membershipData.userDisplay) {
            existingMembership.userDisplay = membershipData.userDisplay;
        } else if (!existingMembership.userDisplay) {
            existingMembership.userDisplay = await fetchUserDisplay(membershipData.userTenantId, models);
        }

        // Update role if provided
        if (membershipData.role) {
            existingMembership.role = membershipData.role;
        }

        await existingMembership.save();
        return existingMembership;
    } else {
        // Fetch userDisplay if not provided
        const userDisplay = membershipData.userDisplay || await fetchUserDisplay(membershipData.userTenantId, models);

        // Create new membership
        const newMembership = new MembershipModel({
            scope: membershipData.scope,
            scopeId: membershipData.scopeId,
            userTenantId: membershipData.userTenantId,
            tenantId: membershipData.tenantId,
            direct: membershipData.direct || false,
            taskCount: increment,
            userDisplay,
            role: membershipData.role,
        });

        await newMembership.save();

        // Create relationship for new membership
        const RelationshipModel = models.relationships;
        if (RelationshipModel) {
            try {
                await RelationshipModel.create({
                    tenantId: membershipData.tenantId,
                    from: {
                        kind: "userTenants",
                        id: membershipData.userTenantId
                    },
                    to: {
                        kind: membershipData.scope,
                        id: membershipData.scopeId
                    },
                    rel: "member_of"
                });
            } catch (error) {
                console.error("Failed to create relationship for mirrored membership:", error);
                // Don't fail membership creation if relationship fails
            }
        }

        return newMembership;
    }
}

/**
 * Remove or decrement a membership record
 */
export async function removeMembership(
    membershipData: MembershipData,
    models: ModelRegistry,
    decrement: number = 1
): Promise<boolean> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const query = {
        scope: membershipData.scope,
        scopeId: membershipData.scopeId,
        userTenantId: membershipData.userTenantId,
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
    models: ModelRegistry
): Promise<MembershipDocument[]> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const searchQuery: MongoFilter = {
        tenantId: query.tenantId,
    };

    if (query.userTenantId) {
        searchQuery.userTenantId = query.userTenantId;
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
 * Get all memberships for a specific scope (e.g., all users with access to a project).
 * `scope` / `scopeId` / `tenantId` are filter values (item fields, cast by Mongo).
 */
export async function getScopeMemberships(
    scope: unknown,
    scopeId: unknown,
    tenantId: unknown,
    models: { memberships?: Pick<MembershipModel, "find"> }
): Promise<MembershipDocument[]> {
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
    userTenantId: IdLike,
    scope: string,
    scopeId: IdLike,
    tenantId: IdLike,
    models: ModelRegistry
): Promise<boolean> {
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    const membership = await MembershipModel.findOne({
        userTenantId,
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
    scopeFilters: Array<{ scope: string; scopeId?: IdLike }>,
    tenantId: IdLike,
    models: ModelRegistry
): Promise<unknown[]> {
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
    }).distinct('userTenantId');

    return memberships;
}

/**
 * Bulk update memberships for multiple users
 */
export async function bulkUpsertMemberships(
    memberships: MembershipData[],
    models: ModelRegistry,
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
    models: ModelRegistry,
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
    scopeId: IdLike,
    tenantId: IdLike,
    oldUserIds: IdLike[],
    newUserIds: IdLike[],
    models: ModelRegistry,
    isDirect: boolean = false
): Promise<void> {
    // Convert to strings for comparison
    const oldIds = oldUserIds.map(id => id.toString());
    const newIds = newUserIds.map(id => id.toString());

    // Find users that were removed (in old but not in new)
    const removedUserIds = oldIds.filter(oldId => !newIds.includes(oldId));

    // Remove memberships for unassigned users
    for (const userTenantId of removedUserIds) {
        await removeMembership({
            scope,
            scopeId,
            userTenantId,
            tenantId,
            direct: isDirect
        }, models, 1);
    }
}

/**
 * Create direct memberships for a document's assignees, owner, and createdBy
 */
export async function createDirectMemberships(
    doc: MembershipSourceDocument,
    scope: string,
    tenantId: IdLike,
    models: ModelRegistry,
    triggerFields: readonly string[] = ["assignees", "owner", "createdBy"]
): Promise<void> {
    if (!doc._id) {
        throw new Error("Document must have an _id to create memberships");
    }

    // Create memberships for each trigger field
    for (const field of triggerFields) {
        const userTenantIds = extractUserIdsFromField(doc, field);

        for (const userTenantId of userTenantIds) {
            await upsertMembership({
                scope,
                scopeId: doc._id,
                userTenantId,
                tenantId,
                direct: true, // This is direct access
                taskCount: 1 // Direct memberships need proper reference counting
            }, models, 1); // Start with count of 1 for direct memberships
        }
    }
}

/**
 * Sync direct memberships when document fields change
 */
export async function syncDirectMemberships(
    oldDoc: MembershipSourceDocument | null | undefined,
    newDoc: MembershipSourceDocument,
    scope: string,
    tenantId: IdLike,
    models: ModelRegistry,
    changedFields: string[],
    triggerFields: readonly string[] = ["assignees", "owner", "createdBy"]
): Promise<void> {
    if (!newDoc._id) {
        throw new Error("Document must have an _id to sync memberships");
    }

    // Only process fields that both changed and are trigger fields
    const relevantFields = changedFields.filter(field =>
        triggerFields.some(trigger => field === trigger || field.startsWith(`${trigger}.`))
    );

    for (const trigger of triggerFields) {
        const hasRelevantChange = relevantFields.some(field =>
            field === trigger || field.startsWith(`${trigger}.`)
        );

        if (!hasRelevantChange) continue;

        const oldUserIds = oldDoc ? extractUserIdsFromField(oldDoc, trigger) : [];
        const newUserIds = extractUserIdsFromField(newDoc, trigger);

        // Sync memberships for this field
        await syncMembershipsForUpdate(
            scope,
            newDoc._id,
            tenantId,
            oldUserIds,
            newUserIds,
            models,
            true // isDirect = true
        );

        // Add memberships for new users
        const oldIds = oldUserIds.map(id => id.toString());
        const newUsers = newUserIds.filter(userTenantId =>
            !oldIds.includes(userTenantId.toString())
        );

        for (const userTenantId of newUsers) {
            await upsertMembership({
                scope,
                scopeId: newDoc._id,
                userTenantId,
                tenantId,
                direct: true,
                taskCount: 1
            }, models, 1);
        }
    }
}

/**
 * Remove all direct memberships for a document
 */
export async function removeDirectMemberships(
    doc: MembershipSourceDocument,
    scope: string,
    tenantId: IdLike,
    models: ModelRegistry,
    triggerFields: readonly string[] = ["assignees", "owner", "createdBy"]
): Promise<void> {
    if (!doc._id) {
        throw new Error("Document must have an _id to remove memberships");
    }

    // Remove all direct memberships for this document
    const MembershipModel = models.memberships;
    if (!MembershipModel) {
        throw new Error("Membership model not found");
    }

    await MembershipModel.deleteMany({
        scope,
        scopeId: doc._id,
        tenantId,
        direct: true
    });
}

/**
 * Extract user IDs from a document field (handles assignees array, owner, createdBy)
 */
function extractUserIdsFromField(
    doc: MembershipSourceDocument,
    field: string
): IdLike[] {
    if (field === "assignees" && Array.isArray(doc.assignees)) {
        return doc.assignees.map((assignee) => assignee.subjectId);
    } else if (field === "owner" || field === "createdBy") {
        const userId = doc[field];
        if (userId) return [userId];
    }
    return [];
}

/**
 * Create mirrored memberships for a membership based on access mirroring config
 * This is the new approach that works without assignees arrays
 */
export async function createMirroredMembershipsForScope(
    membership: MirrorSourceMembership,
    scopeConfig: MirroringScopeConfig | null | undefined,
    models: ModelRegistry
): Promise<void> {
    const mirroringConfig = scopeConfig?.accessMirroring;
    if (!mirroringConfig?.enabled || !mirroringConfig?.targets) {
        return;
    }

    const sourceModel = models[membership.scope];
    if (!sourceModel) {
        console.warn(`Model for scope ${membership.scope} not found`);
        return;
    }

    // Fetch the source document to get relation fields
    const sourceDoc = await sourceModel.findById(membership.scopeId);
    if (!sourceDoc) {
        console.warn(`Source document not found: ${membership.scope}/${membership.scopeId}`);
        return;
    }

    // Process each target
    for (const target of mirroringConfig.targets) {
        try {
            if (target.strategy === "direct") {
                // Direct: use relationField value as scopeId
                const targetScopeId = readProperty(sourceDoc, String(target.relationField));
                if (!targetScopeId) {
                    console.warn(`Relation field ${target.relationField} not found on ${membership.scope}`);
                    continue;
                }

                await upsertMembership({
                    scope: target.category,
                    scopeId: targetScopeId,
                    userTenantId: membership.userTenantId,
                    tenantId: membership.tenantId,
                    direct: false, // This is inherited access
                }, models, 1);

            } else if (target.strategy === "indirect") {
                // Indirect: find documents where matchField equals relationField value
                const matchValue = target.relationField ? readProperty(sourceDoc, String(target.relationField)) : sourceDoc._id;
                if (!matchValue) {
                    console.warn(`Match value not found for indirect mirroring`);
                    continue;
                }

                const targetModel = models[target.category];
                if (!targetModel) {
                    console.warn(`Target model ${target.category} not found`);
                    continue;
                }

                const matchingDocs = await targetModel.find({
                    [String(target.matchField)]: matchValue,
                    tenantId: membership.tenantId
                });

                for (const matchingDoc of matchingDocs) {
                    await upsertMembership({
                        scope: target.category,
                        scopeId: matchingDoc._id,
                        userTenantId: membership.userTenantId,
                        tenantId: membership.tenantId,
                        direct: false,
                    }, models, 1);
                }
            }
        } catch (error) {
            console.error(`Failed to create mirrored membership for target ${target.category}:`, error);
        }
    }
}

/**
 * Remove mirrored memberships when a membership is deleted
 */
export async function removeMirroredMembershipsForScope(
    membership: MirrorSourceMembership,
    scopeConfig: MirroringScopeConfig | null | undefined,
    models: ModelRegistry
): Promise<void> {
    const mirroringConfig = scopeConfig?.accessMirroring;
    if (!mirroringConfig?.enabled || !mirroringConfig?.targets) {
        return;
    }

    const sourceModel = models[membership.scope];
    if (!sourceModel) {
        console.warn(`Model for scope ${membership.scope} not found`);
        return;
    }

    // Fetch the source document to get relation fields
    const sourceDoc = await sourceModel.findById(membership.scopeId);
    if (!sourceDoc) {
        console.warn(`Source document not found: ${membership.scope}/${membership.scopeId}`);
        return;
    }

    // Process each target
    for (const target of mirroringConfig.targets) {
        try {
            if (target.strategy === "direct") {
                const targetScopeId = readProperty(sourceDoc, String(target.relationField));
                if (!targetScopeId) continue;

                await removeMembership({
                    scope: target.category,
                    scopeId: targetScopeId,
                    userTenantId: membership.userTenantId,
                    tenantId: membership.tenantId,
                    direct: false,
                }, models, 1);

            } else if (target.strategy === "indirect") {
                const matchValue = target.relationField ? readProperty(sourceDoc, String(target.relationField)) : sourceDoc._id;
                if (!matchValue) continue;

                const targetModel = models[target.category];
                if (!targetModel) continue;

                const matchingDocs = await targetModel.find({
                    [String(target.matchField)]: matchValue,
                    tenantId: membership.tenantId
                });

                for (const matchingDoc of matchingDocs) {
                    await removeMembership({
                        scope: target.category,
                        scopeId: matchingDoc._id,
                        userTenantId: membership.userTenantId,
                        tenantId: membership.tenantId,
                        direct: false,
                    }, models, 1);
                }
            }
        } catch (error) {
            console.error(`Failed to remove mirrored membership for target ${target.category}:`, error);
        }
    }
}