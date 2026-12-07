/**
 * Writes requested by lifecycle hooks (`updateItem` in afterNew / afterUpdate /
 * afterPdfExtraction / triggerParentHooks). The hook's whole resolved filter is
 * the write filter, and the server-side tenant is ANDed in for tenant-scoped
 * models, so a hook can never write across tenants or broaden into a
 * match-all update. Server-only.
 */
import {
    updateItemFromDb,
    updateDocument,
    isTenantScopedModel,
} from "@moix197/db/server";
import { scopeFilterToTenant } from "@moix197/helpers/src/filterParser";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import type { ClientSession } from "mongoose";

function assertResolvedFilter(filter: unknown, category: string): asserts filter is Record<string, unknown> {
    const entries =
        filter && typeof filter === "object" && !Array.isArray(filter)
            ? Object.entries(filter)
            : [];
    if (entries.length === 0 || entries.some(([, v]) => v === undefined || v === null)) {
        throw new Error(`Lifecycle hook update on "${category}" has an empty or unresolved filter`);
    }
}

/**
 * The filter a hook write runs with: the hook's resolved filter plus the
 * caller's tenant (server tenant wins) when the target model is tenant-scoped.
 * Throws on an empty/unresolved filter, a system category, or a tenant-scoped
 * target without a tenant.
 */
export function buildHookWriteFilter({
    filter,
    category,
    model,
    tenantId,
}: {
    filter: unknown;
    category: string;
    model: unknown;
    tenantId: string | undefined;
}): Record<string, unknown> {
    assertResolvedFilter(filter, category);
    // Platform data owned by the system tenant is never a tenant hook's target.
    if (category.startsWith("system.")) {
        throw new Error(`Lifecycle hooks cannot write to system category "${category}"`);
    }
    if (!isTenantScopedModel(model)) return { ...filter };
    return scopeFilterToTenant(filter, tenantId);
}

export interface HookUpdateArgs {
    category: string;
    data: Record<string, unknown>;
    models: Record<string, unknown>;
    filter: unknown;
    modelKey?: string;
    session?: ClientSession;
}

/** Applies one hook `updateItem` operation with buildHookWriteFilter's filter. */
export async function updateItemFromHook(
    { category, data, models, filter, modelKey, session }: HookUpdateArgs,
    tenantId: string | undefined,
) {
    const actualModelKey = modelKey || category;
    const model = models?.[actualModelKey];
    if (!model) throw new Error(`No model found for hook update on "${category}"`);
    const writeFilter = buildHookWriteFilter({ filter, category, model, tenantId });
    const { _id, ...rest } = writeFilter;
    // An operator such as { $ne: x } stringifies to "[object Object]" and is kept in the filter.
    const id = idToString(_id);
    if (isObjectIdString(id)) {
        return updateItemFromDb({
            id,
            category,
            data,
            models,
            modelKey: actualModelKey,
            filterValues: rest,
            session,
        });
    }
    // No plain _id (e.g. { scopeId }): same single-document update, by the full filter.
    return updateDocument(model, writeFilter, data, null, session ?? null);
}
