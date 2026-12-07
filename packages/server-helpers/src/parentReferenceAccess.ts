/**
 * Authorizes client-supplied parent references on create/update before any
 * write. A reference is either the scope convention (`scope` names a category,
 * `scopeId` the parent item) or a field that a hook `updateItem` filter uses as
 * the target `_id` (e.g. weddings `filter: { _id: "scopeId" }` → projects), so
 * hooks never write to a parent the caller couldn't read. The parent must exist
 * in the caller's membership tenant and pass the same data-scope and visibility
 * rules as a getData read; otherwise it looks missing. Server-only.
 */
import { buildDataScopeFilter, getByPath } from "@moix197/helpers";
import type { UserTenantContext } from "@moix197/helpers/src/types/authContext";
import {
    prepareVisibilityContext,
    type VisibilityContext,
    type VisibilityConfig,
} from "@moix197/helpers/src/visibilitySystem";
import { isObjectIdString, idToString } from "@moix197/helpers/src/objectId";
import { getMembershipTenantId } from "./routeHelpers";

export interface ParentReference {
    field: string;
    category: string;
    id: unknown;
}

type Configs = Record<string, unknown>;

interface HookLike {
    type?: unknown;
    category?: unknown;
    filter?: { _id?: unknown };
    itemId?: unknown;
}

interface CategoryConfigLike {
    afterNew?: HookLike[];
    afterPdfExtraction?: HookLike[];
    forms?: { update?: { afterUpdate?: HookLike[] } };
    data?: { model?: string };
}

function isConfigKey(category: unknown, configs: Configs): category is string {
    return typeof category === "string" && Object.prototype.hasOwnProperty.call(configs, category);
}

/** Value at `field`: a literal (dot-notation update) key first, else the nested path. */
function readField(values: Record<string, unknown> | null | undefined, field: string): unknown {
    if (!values) return undefined;
    if (Object.prototype.hasOwnProperty.call(values, field)) return values[field];
    return field.includes(".") ? getByPath(values, field) : undefined;
}

function hasValue(values: Record<string, unknown> | null | undefined, field: string): boolean {
    const value = readField(values, field);
    return value != null && value !== "";
}

/** Hook lists whose `updateItem` filters can write to another category's item. */
function getWriteHooks(cfg: unknown): HookLike[] {
    const cfgForCat = cfg as CategoryConfigLike | undefined;
    return [
        ...(cfgForCat?.afterNew ?? []),
        ...(cfgForCat?.forms?.update?.afterUpdate ?? []),
        ...(cfgForCat?.afterPdfExtraction ?? []),
    ];
}

/** `{ _id: "<field>" }` / `itemId: "<field>"` hook targets that point at another item via one of `values`. */
function collectHookTargetReferences(cfgForCat: unknown, values: Record<string, unknown>): ParentReference[] {
    const refs: ParentReference[] = [];
    for (const hook of getWriteHooks(cfgForCat)) {
        if (hook?.type !== "updateItem" || typeof hook.category !== "string") continue;
        const paths = [hook.filter?._id, hook.itemId].filter(
            (p): p is string => typeof p === "string" && p !== "_id",
        );
        for (const field of paths) {
            if (hasValue(values, field)) refs.push({ field, category: hook.category, id: readField(values, field) });
        }
    }
    return refs;
}

/**
 * The `scopeId` reference when `scope` or `scopeId` is being written; the
 * other half comes from `currentItem` (update changing only one of them).
 * `strict` (final values, right before the write) rejects a `scopeId` whose
 * `scope` is missing or not a config key instead of skipping it.
 */
function collectScopeReference(
    values: Record<string, unknown>,
    configs: Configs,
    currentItem: Record<string, unknown> | null | undefined,
    strict: boolean,
): ParentReference | null {
    if (!hasValue(values, "scope") && !hasValue(values, "scopeId")) return null;
    const scopeId = hasValue(values, "scopeId") ? values.scopeId : currentItem?.scopeId;
    if (scopeId == null || scopeId === "") return null;
    const scope = hasValue(values, "scope") ? values.scope : currentItem?.scope;
    if (isConfigKey(scope, configs)) return { field: "scopeId", category: scope, id: scopeId };
    if (strict) throw new Error(`Invalid reference in "scopeId": unknown parent category`);
    return null;
}

/**
 * Parent references set by `values` (only fields being written are checked).
 * `currentItem` supplies `scope` / `scopeId` when an update changes only the other.
 */
export function collectParentReferences({
    cfgForCat,
    values,
    configs,
    currentItem,
    strict = false,
}: {
    cfgForCat: unknown;
    values: Record<string, unknown>;
    configs: Configs;
    currentItem?: Record<string, unknown> | null;
    strict?: boolean;
}): ParentReference[] {
    const refs = collectHookTargetReferences(cfgForCat, values);
    // A scopeId that a hook already targets has a known parent category.
    const scopeIdIsHookTarget = refs.some((r) => r.field === "scopeId");
    const scopeRef = collectScopeReference(values, configs, currentItem, strict && !scopeIdIsHookTarget);
    if (scopeRef) refs.push(scopeRef);
    const seen = new Set<string>();
    return refs.filter((r) => {
        const key = `${r.category}:${idToString(r.id)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/** The read assertParentReferenceReadable issues (a subset of getDataFromDb's props). */
export interface ParentReadArgs {
    category: string;
    data: Record<string, unknown>;
    models: unknown;
    modelKey?: string;
    visibilityContext?: VisibilityContext;
    visibilityConfig?: VisibilityConfig;
    categoryConfig?: unknown;
    select?: string;
    limit?: number;
}

export interface ParentAccessContext {
    configs: Configs;
    userTenant: UserTenantContext | null | undefined;
    userToken: unknown;
    models: unknown;
    getDataFromDb: (args: ParentReadArgs) => Promise<unknown>;
}

/** Throws "Parent item not found" unless the caller can read the referenced item in its tenant. */
export async function assertParentReferenceReadable(
    ref: ParentReference,
    { configs, userTenant, userToken, models, getDataFromDb }: ParentAccessContext,
): Promise<void> {
    const id = idToString(ref.id);
    if (!isConfigKey(ref.category, configs) || !isObjectIdString(id)) {
        throw new Error(`Invalid reference in "${ref.field}"`);
    }
    const parentCfg = configs[ref.category] as CategoryConfigLike | undefined;
    const tenantId = getMembershipTenantId(userTenant);
    const filter = buildDataScopeFilter(parentCfg, userTenant, userToken, { _id: id, tenantId });
    const { visibilityContext, visibilityConfig } = prepareVisibilityContext(parentCfg, userTenant, userToken);
    const rows = await getDataFromDb({
        category: ref.category,
        data: filter,
        models,
        modelKey: parentCfg?.data?.model,
        visibilityContext,
        visibilityConfig,
        categoryConfig: parentCfg,
        select: "_id",
        limit: 1,
    });
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error(`Parent item not found for "${ref.field}"`);
    }
}

/** Collects and checks every parent reference in `values`. */
export async function assertParentReferencesReadable(
    args: {
        cfgForCat: unknown;
        values: Record<string, unknown>;
        currentItem?: Record<string, unknown> | null;
        /** Fail closed on an unresolvable `scope` (use on final, hook-enriched values). */
        strict?: boolean;
    } & ParentAccessContext,
): Promise<void> {
    const refs = collectParentReferences(args);
    for (const ref of refs) {
        await assertParentReferenceReadable(ref, args);
    }
}
