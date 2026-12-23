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
    type DbModel,
    type InsertModel,
    type Models,
} from "@moix197/db/server";
import { isUnconstrainedFilter } from "@moix197/db";
import { scopeFilterToTenant } from "@moix197/helpers/src/filterParser";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import type { ClientSession } from "mongoose";

function assertResolvedFilter(filter: unknown, category: string): asserts filter is Record<string, unknown> {
    const entries: [string, unknown][] =
        filter && typeof filter === "object" && !Array.isArray(filter)
            ? Object.entries(filter)
            : [];
    const hasUnresolvedValue = entries.some(([, v]) => v === undefined || v === null);
    // Unconstrained = empty, or only match-all logical arrays such as { $or: [] }.
    if (hasUnresolvedValue || isUnconstrainedFilter(filter)) {
        throw new Error(`Lifecycle hook update on "${category}" has an empty or unresolved filter`);
    }
}

/**
 * Categories without a `tenantId` path that hooks may still write to (unscoped).
 * Empty on purpose: no current config needs one; adding an entry is a reviewed
 * decision that the hook filter alone is a safe write boundary.
 */
const NON_TENANT_HOOK_TARGETS: ReadonlySet<string> = new Set<string>();

/**
 * The filter a hook write runs with: the hook's resolved filter plus the
 * caller's tenant (server tenant wins). Throws on an empty/unresolved filter,
 * a system category, a target model without a `tenantId` path (unless in
 * NON_TENANT_HOOK_TARGETS), or a tenant-scoped target without a tenant.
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
    if (!isTenantScopedModel(model)) {
        if (NON_TENANT_HOOK_TARGETS.has(category)) return { ...filter };
        throw new Error(`Lifecycle hooks cannot write to non-tenant category "${category}"`);
    }
    return scopeFilterToTenant(filter, tenantId);
}

/** Models a hook update reaches (`updateOne` / `schema`). */
export type HookUpdateModels = Models<Pick<DbModel, "updateOne" | "schema">>;

/** Models a hook write reaches: inserts (`new Model(...)`) and updates (`updateOne` / `schema`). */
export type HookWriteModels = Models<InsertModel & Pick<DbModel, "updateOne" | "schema">>;

export interface HookUpdateArgs {
    category: string;
    data: Record<string, unknown>;
    /** Absent registry: the update fails with "No model found" (engine runs without models). */
    models: HookUpdateModels | undefined;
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
    const result = isObjectIdString(id)
        ? await updateItemFromDb({
              id,
              category,
              data,
              models,
              modelKey: actualModelKey,
              filterValues: rest,
              session,
          })
        : // No plain _id (e.g. { scopeId }): same single-document update, by the full filter.
          await updateDocument(model, writeFilter, data, null, session ?? null);
    warnIfNothingMatched(result, category, tenantId);
    return result;
}

/** A hook update that matches nothing is otherwise silent; log where (no document contents). */
function warnIfNothingMatched(result: unknown, category: string, tenantId: string | undefined) {
    const matched = (result as { matchedCount?: unknown } | null)?.matchedCount;
    if (matched === 0) {
        console.warn(
            `[hookWrites] hook update on "${category}" matched no document (tenant ${tenantId ?? "none"})`,
        );
    }
}
