import { getDataFromDb, type Filter } from "@moix197/db/server";
import type { DataRecord, IdLike } from "@moix197/helpers";
import type { RelationshipDocument } from "@moix197/helpers/src/types/modelTypes";
import type { HookModelRegistry } from "./src/hookEngineTypes";

/**
 * Query relationships for an entity
 * @param params - Query parameters
 * @returns Array of relationship documents
 */
export async function getRelationships({
    tenantId,
    entityKind,
    entityId,
    direction = "both", // "from" | "to" | "both"
    relType,
    targetKind,
    models,
}: {
    tenantId: string;
    entityKind: string;
    entityId: string;
    direction?: "from" | "to" | "both";
    relType?: string;
    targetKind?: string;
    models: HookModelRegistry;
}) {
    const query: Filter = { tenantId };

    // Build query based on direction
    if (direction === "both") {
        query.$or = [
            { "from.kind": entityKind, "from.id": entityId },
            { "to.kind": entityKind, "to.id": entityId },
        ];
    } else if (direction === "from") {
        query["from.kind"] = entityKind;
        query["from.id"] = entityId;
    } else if (direction === "to") {
        query["to.kind"] = entityKind;
        query["to.id"] = entityId;
    }

    // Add optional filters
    if (relType) query.rel = relType;

    // Filter by target kind (works for "from" or "to" direction only)
    if (targetKind && direction !== "both") {
        if (direction === "from") {
            query["to.kind"] = targetKind;
        } else {
            query["from.kind"] = targetKind;
        }
    }

    return await getDataFromDb<RelationshipDocument>({
        category: "relationships",
        data: query,
        models,
    });
}

/**
 * Get related items with populated data
 * Fetches relationships and then fetches the actual related items
 * @param params - Query parameters
 * @returns Array of related items
 */
export async function getRelatedItems({
    tenantId,
    entityKind,
    entityId,
    direction = "from", // "from" | "to"
    relType,
    targetKind,
    models,
}: {
    tenantId: string;
    entityKind: string;
    entityId: string;
    direction?: "from" | "to";
    relType?: string;
    targetKind?: string;
    models: HookModelRegistry;
}) {
    // Get relationships
    const relationships = await getRelationships({
        tenantId,
        entityKind,
        entityId,
        direction,
        relType,
        targetKind,
        models,
    });

    if (!relationships || relationships.length === 0) {
        return [];
    }

    // Group by target kind and collect IDs
    const itemsByKind: Record<string, IdLike[]> = {};

    for (const rel of relationships) {
        const target = direction === "from" ? rel.to : rel.from;
        if (!itemsByKind[target.kind]) {
            itemsByKind[target.kind] = [];
        }
        itemsByKind[target.kind].push(target.id);
    }

    // Fetch all related items
    const results: DataRecord[] = [];
    for (const [kind, ids] of Object.entries(itemsByKind)) {
        try {
            const items = await getDataFromDb<DataRecord>({
                category: kind,
                data: { _id: { $in: ids } },
                models,
            });
            results.push(...items);
        } catch (error) {
            console.error(`Error fetching ${kind} items:`, error);
            // Continue with other kinds even if one fails
        }
    }

    return results;
}

/**
 * Get related items grouped by category
 * Useful for displaying related items by type
 * @param params - Query parameters
 * @returns Object with categories as keys and arrays of items as values
 */
export async function getRelatedItemsGrouped({
    tenantId,
    entityKind,
    entityId,
    direction = "from",
    relType,
    models,
}: {
    tenantId: string;
    entityKind: string;
    entityId: string;
    direction?: "from" | "to";
    relType?: string;
    models: HookModelRegistry;
}) {
    // Get relationships
    const relationships = await getRelationships({
        tenantId,
        entityKind,
        entityId,
        direction,
        relType,
        models,
    });

    if (!relationships || relationships.length === 0) {
        return {};
    }

    // Group by target kind and collect IDs
    const itemsByKind: Record<string, IdLike[]> = {};

    for (const rel of relationships) {
        const target = direction === "from" ? rel.to : rel.from;
        if (!itemsByKind[target.kind]) {
            itemsByKind[target.kind] = [];
        }
        itemsByKind[target.kind].push(target.id);
    }

    // Fetch all related items grouped by kind
    const results: Record<string, DataRecord[]> = {};
    for (const [kind, ids] of Object.entries(itemsByKind)) {
        try {
            const items = await getDataFromDb<DataRecord>({
                category: kind,
                data: { _id: { $in: ids } },
                models,
            });
            results[kind] = items;
        } catch (error) {
            console.error(`Error fetching ${kind} items:`, error);
            results[kind] = [];
        }
    }

    return results;
}

/**
 * Check if a relationship exists
 * @param params - Relationship parameters
 * @returns True if relationship exists
 */
export async function relationshipExists({
    tenantId,
    fromKind,
    fromId,
    toKind,
    toId,
    relType,
    models,
}: {
    tenantId: string;
    fromKind: string;
    fromId: string;
    toKind: string;
    toId: string;
    relType: string;
    models: HookModelRegistry;
}) {
    const relationships = await getDataFromDb<RelationshipDocument>({
        category: "relationships",
        data: {
            tenantId,
            "from.kind": fromKind,
            "from.id": fromId,
            "to.kind": toKind,
            "to.id": toId,
            rel: relType,
        },
        models,
    });

    return relationships && relationships.length > 0;
}
