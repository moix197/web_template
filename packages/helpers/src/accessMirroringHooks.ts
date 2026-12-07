import {
    AccessMirroringConfig,
    MirrorableDocument,
    buildAllMembershipOperations,
    applyMembershipOperations,
    cleanupMembershipAccess
} from "./accessMirroring";
import {
    createDirectMemberships,
    syncDirectMemberships,
    removeDirectMemberships,
    createMirroredMembershipsForScope,
    removeMirroredMembershipsForScope,
    MirrorSourceMembership,
    MirroringScopeConfig,
    StoredMembershipSource,
    hasMembershipTenant,
} from "./membershipOperations";
import type { ModelRegistry } from "./types/modelTypes";

/**
 * Hook to execute after document creation - creates memberships for targets
 */
export async function afterCreateMirroringHook(
    doc: MirrorableDocument,
    category: string,
    config: AccessMirroringConfig,
    models: ModelRegistry
): Promise<void> {
    if (!config.enabled) return;

    try {
        const operations = await buildAllMembershipOperations(doc, category, config, models, "add");
        await applyMembershipOperations(operations, models, doc.tenantId);
    } catch (error) {
        console.error(`Failed to create memberships after creating ${category} ${doc._id}:`, error);
    }
}

/**
 * Hook to execute after document update - updates memberships
 */
export async function afterUpdateMirroringHook(
    doc: MirrorableDocument,
    category: string,
    config: AccessMirroringConfig,
    models: ModelRegistry,
    changedFields?: string[],
    oldDoc?: MirrorableDocument | null
): Promise<void> {
    if (!config.enabled) return;

    // Only run if triggered fields changed
    if (changedFields && config.triggers) {
        const hasRelevantChanges = config.triggers.some(trigger =>
            changedFields.includes(trigger)
        );
        if (!hasRelevantChanges) return;
    }

    try {
        const operations = await buildAllMembershipOperations(doc, category, config, models, "update", oldDoc, changedFields);
        await applyMembershipOperations(operations, models, doc.tenantId, oldDoc);
    } catch (error) {
        console.error(`Failed to update memberships after updating ${category} ${doc._id}:`, error);
    }
}

/**
 * Hook to execute after document deletion - cleans up memberships
 */
export async function afterDeleteMirroringHook(
    doc: MirrorableDocument,
    category: string,
    config: AccessMirroringConfig,
    models: ModelRegistry
): Promise<void> {
    if (!config.enabled) return;

    try {
        await cleanupMembershipAccess(doc, category, config, models);
    } catch (error) {
        console.error(`Failed to cleanup memberships after deleting ${category} ${doc._id}:`, error);
    }
}

/**
 * Check if a config has access mirroring enabled
 */
/** Category config slice read for access mirroring. */
export interface AccessMirroringCategoryConfig {
    accessMirroring?: Partial<AccessMirroringConfig> | null;
}

export function hasAccessMirroring(
    config: AccessMirroringCategoryConfig | null | undefined
): config is { accessMirroring: AccessMirroringConfig } {
    return config?.accessMirroring?.enabled === true;
}

/**
 * Get the access mirroring config from a category config
 */
export function getAccessMirroringConfig(
    config: AccessMirroringCategoryConfig | null | undefined
): AccessMirroringConfig | null {
    if (!hasAccessMirroring(config)) {
        return null;
    }
    return config.accessMirroring;
}

/**
 * Create direct memberships for any category (regardless of mirroring config)
 */
export async function runDirectMembershipHook(
    operation: "create" | "update" | "delete",
    doc: MirrorableDocument,
    category: string,
    models: ModelRegistry,
    changedFields?: string[],
    oldDoc?: MirrorableDocument | null,
    triggerFields: string[] = ["assignees", "owner", "createdBy"]
): Promise<void> {
    try {
        switch (operation) {
            case "create":
                await createDirectMemberships(
                    doc,
                    category,
                    doc.tenantId,
                    models,
                    triggerFields
                );
                break;
            case "update":
                if (oldDoc) {
                    await syncDirectMemberships(
                        oldDoc,
                        doc,
                        category,
                        doc.tenantId,
                        models,
                        changedFields || [],
                        triggerFields
                    );
                }
                break;
            case "delete":
                await removeDirectMemberships(
                    doc,
                    category,
                    doc.tenantId,
                    models,
                    triggerFields
                );
                break;
        }
    } catch (error) {
        console.error(`Failed to manage direct memberships for ${category} ${doc._id}:`, error);
    }
}

/**
 * Universal mirroring hook that can be added to any lifecycle
 */
export async function runAccessMirroringHook(
    operation: "create" | "update" | "delete",
    doc: StoredMembershipSource,
    category: string,
    categoryConfig: AccessMirroringCategoryConfig | null | undefined,
    models: ModelRegistry,
    changedFields?: string[],
    oldDoc?: MirrorableDocument | null,
    allConfigs?: Readonly<Record<string, MirroringScopeConfig | undefined>> | null
): Promise<void> {
    // Memberships are tenant-scoped: a row with no tenantId (a `tenants` row)
    // has none to grant, so skip it instead of writing tenant-less memberships.
    if (!hasMembershipTenant(doc)) return;

    // Special handling for memberships - they trigger mirroring based on their scope
    if (category === "memberships") {
        const membership = doc;
        if (!isMirrorSourceMembership(membership) || !allConfigs) {
            return;
        }

        // Get the config for the membership's scope (e.g., tasks config)
        const scopeConfig = allConfigs[membership.scope];
        if (!scopeConfig) {
            return;
        }

        switch (operation) {
            case "create":
                await createMirroredMembershipsForScope(membership, scopeConfig, models);
                break;
            case "delete":
                await removeMirroredMembershipsForScope(membership, scopeConfig, models);
                break;
            // Update operations for memberships don't trigger mirroring
        }
        return;
    }

    // ALWAYS create direct memberships for non-membership documents
    await runDirectMembershipHook(operation, doc, category, models, changedFields, oldDoc);

    // Then handle access mirroring if configured (legacy support)
    const mirroringConfig = getAccessMirroringConfig(categoryConfig);
    if (!mirroringConfig) return;

    switch (operation) {
        case "create":
            await afterCreateMirroringHook(doc, category, mirroringConfig, models);
            break;
        case "update":
            await afterUpdateMirroringHook(doc, category, mirroringConfig, models, changedFields, oldDoc);
            break;
        case "delete":
            await afterDeleteMirroringHook(doc, category, mirroringConfig, models);
            break;
    }
}

/**
 * A `memberships` document (category "memberships"): its `scope` names the
 * category whose mirroring config applies. The schema requires `scope`
 * (String), `scopeId`, `userTenantId` and `tenantId`, so for stored
 * memberships this is the same test as the previous `!membership.scope`.
 */
function isMirrorSourceMembership(
    doc: MirrorableDocument
): doc is MirrorableDocument & MirrorSourceMembership {
    return typeof doc.scope === "string" && doc.scope !== "";
}
