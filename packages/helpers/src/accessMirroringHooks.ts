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
    removeMirroredMembershipsForScope
} from "./membershipOperations";

/**
 * Hook to execute after document creation - creates memberships for targets
 */
export async function afterCreateMirroringHook(
    doc: MirrorableDocument,
    category: string,
    config: AccessMirroringConfig,
    models: any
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
    models: any,
    changedFields?: string[],
    oldDoc?: MirrorableDocument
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
    models: any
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
export function hasAccessMirroring(config: any): config is { accessMirroring: AccessMirroringConfig } {
    return config?.accessMirroring?.enabled === true;
}

/**
 * Get the access mirroring config from a category config
 */
export function getAccessMirroringConfig(config: any): AccessMirroringConfig | null {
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
    models: any,
    changedFields?: string[],
    oldDoc?: MirrorableDocument,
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
    doc: MirrorableDocument,
    category: string,
    categoryConfig: any,
    models: any,
    changedFields?: string[],
    oldDoc?: MirrorableDocument,
    allConfigs?: any
): Promise<void> {
    // Special handling for memberships - they trigger mirroring based on their scope
    if (category === "memberships") {
        const membership = doc as any;
        if (!membership.scope || !allConfigs) {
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