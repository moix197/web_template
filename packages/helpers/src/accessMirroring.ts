import type { IdLike } from "./types/dataTypes";
import type { ModelRegistry } from "./types/modelTypes";
import {
    upsertMembership,
    removeMembership,
    bulkUpsertMemberships,
    bulkRemoveMemberships,
    syncMembershipsForUpdate,
    createDirectMemberships,
    syncDirectMemberships,
    removeDirectMemberships,
    MembershipData,
    MembershipSourceDocument,
} from "./membershipOperations";

export interface MirrorTarget {
    readonly category: string;           // Target category (e.g., "projects")
    readonly relationField?: string;     // Field that links to target (e.g., "projectId")
    readonly strategy?: "direct" | "indirect"; // Direct parent or indirect sibling relationship
    readonly matchField?: string;        // For indirect: field to match on (e.g., "projectId")
    readonly mirrorFields?: readonly string[]; // DEPRECATED: Which fields to mirror (use membership-based mirroring instead)
    readonly childModel?: string;        // Override child model name if different from category
}

export interface AccessMirroringConfig {
    readonly enabled: boolean;
    readonly triggers?: readonly string[]; // DEPRECATED: ["assignees", "owner", "createdBy"] - use membership-based mirroring instead
    readonly targets: readonly MirrorTarget[];
}

/** Source document for mirroring; other keys hold relation fields like projectId. */
export type MirrorableDocument = MembershipSourceDocument;

export interface MembershipOperation {
    targetCategory: string;
    targetId: IdLike;
    sourceCategory: string;
    sourceId: IdLike;
    operation: "add" | "remove" | "update";
    membershipType: "assignees" | "owner" | "createdBy";
    users: IdLike[]; // The user IDs to create memberships for
}

/**
 * Extract user IDs from a document field
 */
export function extractUserIds(
    doc: MirrorableDocument,
    field: string
): IdLike[] {
    if (field === "assignees" && Array.isArray(doc.assignees)) {
        return doc.assignees.map(assignee => assignee.subjectId);
    } else if (field === "owner" || field === "createdBy") {
        const userId = doc[field];
        if (userId) return [userId];
    }
    return [];
}

/**
 * Build membership operations based on document changes and config (direct strategy only)
 */
export function buildMembershipOperations(
    sourceDoc: MirrorableDocument,
    sourceCategory: string,
    config: AccessMirroringConfig,
    operation: "add" | "remove" | "update" = "update"
): MembershipOperation[] {
    if (!config.enabled) {
        return [];
    }

    // Default triggers if not specified (backwards compatibility)
    const triggers = config.triggers || ["assignees", "owner", "createdBy"];

    const operations: MembershipOperation[] = [];

    config.targets.forEach(target => {
        if (target.strategy === "indirect") return; // Skip indirect, handle separately

        const relationValue = sourceDoc[target.relationField || "_id"];
        if (!relationValue) return;

        const mirrorFields = target.mirrorFields || ["assignees", "owner", "createdBy"];

        mirrorFields.forEach(field => {
            if (triggers.includes(field)) {
                const users = extractUserIds(sourceDoc, field);
                if (users.length > 0) {
                    operations.push({
                        targetCategory: target.category,
                        targetId: relationValue,
                        sourceCategory,
                        sourceId: sourceDoc._id,
                        operation,
                        // Unchecked: mirrorFields is typed string[] in the (deprecated) config.
                        membershipType: field as "assignees" | "owner" | "createdBy",
                        users
                    });
                }
            }
        });
    });

    return operations;
}

/**
 * Build indirect membership operations by querying the database for matching documents
 */
export async function buildIndirectMembershipOperations(
    sourceDoc: MirrorableDocument,
    sourceCategory: string,
    config: AccessMirroringConfig,
    models: ModelRegistry,
    operation: "add" | "remove" | "update" = "update"
): Promise<MembershipOperation[]> {
    if (!config.enabled) {
        return [];
    }

    // Default triggers if not specified (backwards compatibility)
    const triggers = config.triggers || ["assignees", "owner", "createdBy"];

    const operations: MembershipOperation[] = [];

    // Process indirect targets
    const indirectTargets = config.targets.filter(target => target.strategy === "indirect");

    for (const target of indirectTargets) {
        try {
            if (!target.matchField) {
                console.warn(`Indirect target ${target.category} missing matchField, skipping`);
                continue;
            }

            const targetModel = models[target.category];
            if (!targetModel) {
                console.warn(`Model for category ${target.category} not found, skipping indirect mirroring`);
                continue;
            }

            // For indirect strategy: find documents where matchField equals source document's relation field
            // Example: find weddings where wedding.projectId = task.projectId (both share same projectId)
            // Or: find weddings where wedding.projectId = project._id (direct relationship)
            const matchValue = target.relationField ? sourceDoc[target.relationField] : sourceDoc._id;
            const query = {
                [target.matchField]: matchValue,
                tenantId: sourceDoc.tenantId // Ensure tenant isolation
            };

            const matchingDocs = await targetModel.find(query);

            // Create membership operations for each matching document
            for (const matchingDoc of matchingDocs) {
                const mirrorFields = target.mirrorFields || ["assignees", "owner", "createdBy"];

                mirrorFields.forEach(field => {
                    if (triggers.includes(field)) {
                        const users = extractUserIds(sourceDoc, field);
                        if (users.length > 0) {
                            operations.push({
                                targetCategory: target.category,
                                targetId: matchingDoc._id,
                                sourceCategory,
                                sourceId: sourceDoc._id,
                                operation,
                                // Unchecked: mirrorFields is typed string[] in the (deprecated) config.
                                membershipType: field as "assignees" | "owner" | "createdBy",
                                users
                            });
                        }
                    }
                });
            }
        } catch (error) {
            console.error(`Failed to build indirect membership operations for ${target.category}:`, error);
        }
    }

    return operations;
}

/**
 * Build removal operations for users that were removed during an update
 */
export async function buildRemovalOperationsForUpdate(
    oldDoc: MirrorableDocument,
    newDoc: MirrorableDocument,
    sourceCategory: string,
    config: AccessMirroringConfig,
    models: ModelRegistry
): Promise<MembershipOperation[]> {
    if (!config.enabled || !oldDoc) {
        return [];
    }

    // Default triggers if not specified (backwards compatibility)
    const triggers = config.triggers || ["assignees", "owner", "createdBy"];

    const operations: MembershipOperation[] = [];

    // Check each trigger field to see if users were removed
    for (const triggerField of triggers) {
        const oldUsers = extractUserIds(oldDoc, triggerField);
        const newUsers = extractUserIds(newDoc, triggerField);

        // Find users that were removed (in old but not in new)
        const removedUserIds = oldUsers.filter(oldUserId =>
            !newUsers.some(newUserId => newUserId.toString() === oldUserId.toString())
        );

        if (removedUserIds.length === 0) continue;

        // Build removal operations for each target
        for (const target of config.targets) {
            const mirrorFields = target.mirrorFields || ["assignees", "owner", "createdBy"];

            if (!mirrorFields.includes(triggerField)) continue;

            if (target.strategy === "direct") {
                const relationValue = oldDoc[target.relationField || "_id"];
                if (!relationValue) continue;

                operations.push({
                    targetCategory: target.category,
                    targetId: relationValue,
                    sourceCategory,
                    sourceId: oldDoc._id,
                    operation: "remove",
                    // Unchecked: triggers is typed string[] in the (deprecated) config.
                    membershipType: triggerField as "assignees" | "owner" | "createdBy",
                    users: removedUserIds
                });
            } else if (target.strategy === "indirect") {
                // Handle indirect removal operations
                if (!target.matchField) continue;

                const targetModel = models[target.category];
                if (!targetModel) continue;

                const matchValue = target.relationField ? oldDoc[target.relationField] : oldDoc._id;
                const query = {
                    [target.matchField]: matchValue,
                    tenantId: oldDoc.tenantId
                };

                try {
                    const matchingDocs = await targetModel.find(query);

                    for (const matchingDoc of matchingDocs) {
                        operations.push({
                            targetCategory: target.category,
                            targetId: matchingDoc._id,
                            sourceCategory,
                            sourceId: oldDoc._id,
                            operation: "remove",
                            // Unchecked: triggers is typed string[] in the (deprecated) config.
                            membershipType: triggerField as "assignees" | "owner" | "createdBy",
                            users: removedUserIds
                        });
                    }
                } catch (error) {
                    console.error(`Failed to build indirect removal operations for ${target.category}:`, error);
                }
            }
        }
    }

    return operations;
}

/**
 * Create direct memberships for the source document itself
 */
export async function createSourceDocumentMemberships(
    sourceDoc: MirrorableDocument,
    sourceCategory: string,
    config: AccessMirroringConfig,
    models: ModelRegistry,
    operation: "add" | "remove" | "update" = "update",
    oldDoc?: MirrorableDocument,
    changedFields?: string[]
): Promise<void> {
    if (!config.enabled) return;

    // Default triggers if not specified (backwards compatibility)
    const triggers = config.triggers || ["assignees", "owner", "createdBy"];

    try {
        if (operation === "add") {
            // Create direct memberships for the source document
            await createDirectMemberships(
                sourceDoc,
                sourceCategory,
                sourceDoc.tenantId,
                models,
                triggers
            );
        } else if (operation === "update" && oldDoc) {
            // Sync direct memberships when fields change
            await syncDirectMemberships(
                oldDoc,
                sourceDoc,
                sourceCategory,
                sourceDoc.tenantId,
                models,
                changedFields || [],
                triggers
            );
        } else if (operation === "remove") {
            // Remove all direct memberships for the source document
            await removeDirectMemberships(
                sourceDoc,
                sourceCategory,
                sourceDoc.tenantId,
                models,
                triggers
            );
        }
    } catch (error) {
        console.error(`Failed to manage direct memberships for ${sourceCategory} ${sourceDoc._id}:`, error);
    }
}

/**
 * Build all membership operations (direct and indirect mirroring only)
 * Direct memberships for the source document are handled separately by runDirectMembershipHook
 */
export async function buildAllMembershipOperations(
    sourceDoc: MirrorableDocument,
    sourceCategory: string,
    config: AccessMirroringConfig,
    models: ModelRegistry,
    operation: "add" | "remove" | "update" = "update",
    oldDoc?: MirrorableDocument | null,
    changedFields?: string[]
): Promise<MembershipOperation[]> {
    const operations: MembershipOperation[] = [];

    // For update operations, build removal operations for users that were removed from mirrored targets
    if (operation === "update" && oldDoc) {
        const removalOperations = await buildRemovalOperationsForUpdate(oldDoc, sourceDoc, sourceCategory, config, models);
        operations.push(...removalOperations);
    }

    // Get direct mirroring operations for current users (mirroring to target categories)
    const directOperations = buildMembershipOperations(sourceDoc, sourceCategory, config, operation);
    operations.push(...directOperations);

    // Get indirect mirroring operations for current users (mirroring to target categories)
    const indirectOperations = await buildIndirectMembershipOperations(sourceDoc, sourceCategory, config, models, operation);
    operations.push(...indirectOperations);

    return operations;
}

/**
 * Apply membership operations to create/update/remove memberships
 */
export async function applyMembershipOperations(
    operations: MembershipOperation[],
    models: ModelRegistry,
    tenantId: IdLike,
    oldDoc?: MirrorableDocument | null
): Promise<void> {
    for (const operation of operations) {
        try {
            await applyMembershipOperation(operation, models, tenantId, oldDoc);
        } catch (error) {
            console.error(`Failed to apply membership operation:`, error, operation);
        }
    }
}

/**
 * Apply a single membership operation
 */
async function applyMembershipOperation(
    operation: MembershipOperation,
    models: ModelRegistry,
    tenantId: IdLike,
    oldDoc?: MirrorableDocument | null
): Promise<void> {
    const { targetCategory, targetId, operation: op, users } = operation;

    // Apply operation for each user
    for (const userTenantId of users) {
        const membershipData: MembershipData = {
            scope: targetCategory,
            scopeId: targetId,
            userTenantId: userTenantId,
            tenantId: tenantId,
            direct: false, // Inherited access from source
        };

        if (op === "add" || op === "update") {
            await upsertMembership(membershipData, models, 1);
        } else if (op === "remove") {
            await removeMembership(membershipData, models, 1);
        }
    }
}

/**
 * Clean up memberships when source document is deleted
 */
export async function cleanupMembershipAccess(
    sourceDoc: MirrorableDocument,
    sourceCategory: string,
    config: AccessMirroringConfig,
    models: ModelRegistry
): Promise<void> {
    if (!config.enabled) return;

    // Use buildAllMembershipOperations to handle both direct and indirect cleanup
    const operations = await buildAllMembershipOperations(sourceDoc, sourceCategory, config, models, "remove");
    await applyMembershipOperations(operations, models, sourceDoc.tenantId);
}