import {
    broadcastRealtimeEvent,
    buildDataScopeFilter,
    type DataRecord,
    type DataScopeUserTenant,
} from "@moix197/helpers";
import { getByPathStrict } from "@moix197/helpers/src/utils";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { isRecord } from "@moix197/helpers/src/configHelpers/readFormFields";
import {
    buildReadVisibilityFilter,
    type Filter,
    type Models,
    type ReadModel,
    type VisibilityReadModels,
} from "@moix197/db/server";
import {
    prepareVisibilityContext,
    type VisibilityCategoryConfig,
} from "@moix197/helpers/src/visibilitySystem";
import type { UserTenantContext } from "@moix197/helpers/src/types/authContext";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import { runPostCommit } from "./postCommit";
import type { HookModelRegistry, HookUserContext, HookUserTenant } from "./hookEngineTypes";
import { callOptionalToString } from "./untypedAccess";

/**
 * Tenant id from the membership returned by requireUserWithRole (populated or not).
 * Prefer this over client-sent activeTenant for DB filters.
 */
export function getMembershipTenantId(userTenant: unknown): string {
    const tenantId = idToString(readProperty(userTenant, "tenantId"));
    if (!isObjectIdString(tenantId)) {
        throw new Error("We could not find the workspace related to this user.");
    }
    return tenantId;
}

/**
 * Filter that pins a single-item read/write to the caller's tenant.
 * `tenants` docs are the tenant itself and `users` are global identities
 * (only the caller's own), so neither carries a tenantId field.
 */
export function buildTenantItemFilter({
    category,
    id,
    tenantId,
    userId,
}: {
    category: string;
    id: unknown;
    tenantId: string;
    userId?: unknown;
}): { _id: string; tenantId?: string } {
    if (!isObjectIdString(id)) {
        throw new Error("A valid item id is required");
    }
    if (!isObjectIdString(tenantId)) {
        throw new Error("A tenant is required for this operation");
    }
    if (category === "tenants" || category === "users") {
        const ownId = category === "tenants" ? tenantId : idToString(userId);
        if (id !== ownId) throw new Error(`${category} item not found`);
        return { _id: id };
    }
    return { _id: id, tenantId };
}

export type ScopedItemFilter = { _id: string; tenantId?: string } & Record<string, unknown>;

/**
 * Filter for single-item writes (update, bulkUpdate, delete): the tenant pin from
 * `buildTenantItemFilter` AND the category's data scope (`buildDataScopeFilter`,
 * the same rule getData applies to reads), so a member can't modify items owned
 * by another member of a user-scoped category. `tenants`/`users` are already
 * pinned to the caller's own id and carry no scope field.
 */
export function buildScopedItemFilter({
    category,
    id,
    cfgForCat,
    userTenant,
    userToken,
}: {
    category: string;
    id: unknown;
    cfgForCat: unknown;
    userTenant: DataScopeUserTenant | null | undefined;
    userToken: unknown;
}): ScopedItemFilter {
    const base = buildTenantItemFilter({
        category,
        id,
        tenantId: getMembershipTenantId(userTenant),
        userId: readProperty(userToken, "id"),
    });
    if (category === "tenants" || category === "users") return base;
    // The result is `base` itself or a copy with the scope field added, so `_id` / `tenantId` are still there.
    return buildDataScopeFilter(category, cfgForCat, userTenant, userToken, base) as ScopedItemFilter;
}

/**
 * The caller's read-visibility constraint for one category (visibility rules,
 * memberships, `related` parent membership), built by the same
 * `buildReadVisibilityFilter` getDataFromDb applies to reads. It depends only
 * on caller + category, so a bulk write computes it once and reuses it.
 * `filter: null` = no constraint (no visibility config, or a global-visibility
 * role). Throws when the builder fails (fail closed: no write without it).
 */
export interface CallerVisibility {
    readonly filter: Filter | null;
}

export async function buildCallerVisibility({
    category,
    cfgForCat,
    userTenant,
    userToken,
    models,
}: {
    category: string;
    cfgForCat: unknown;
    userTenant: DataScopeUserTenant | null | undefined;
    userToken: unknown;
    models: VisibilityReadModels;
}): Promise<CallerVisibility> {
    if (category === "tenants" || category === "users") return { filter: null };
    // Unchecked: `cfgForCat` is developer config; a membership without `_id` is rejected right below.
    const { visibilityContext, visibilityConfig } = prepareVisibilityContext(
        category,
        cfgForCat as VisibilityCategoryConfig | null | undefined,
        userTenant as UserTenantContext | null | undefined,
        userToken,
    );
    // Both read builders return `{}` for global-visibility roles: skip the call.
    if (!visibilityContext || visibilityContext.isTenantOwner) return { filter: null };
    // Without a membership id the membership lookups can't be scoped to the caller.
    if (!userTenant?._id) {
        throw new Error("A workspace membership is required to access this data");
    }
    const filter = await buildReadVisibilityFilter({
        category,
        models,
        visibilityContext,
        visibilityConfig,
        categoryConfig: cfgForCat,
    });
    return { filter: filter && Object.keys(filter).length > 0 ? filter : null };
}

/** ANDs a caller visibility constraint into an item filter (keeps any existing `$and`). */
export function withCallerVisibility(
    itemFilter: ScopedItemFilter,
    visibility: CallerVisibility,
): ScopedItemFilter {
    if (!visibility.filter) return itemFilter;
    const existing = Array.isArray(itemFilter.$and) ? itemFilter.$and : [];
    return { ...itemFilter, $and: [...existing, visibility.filter] };
}

/**
 * Filter for a write by id (update, bulkUpdate, delete, pdf extract, file
 * uploads into an item's folder) that matches only an item the caller could
 * read: tenant pin + data scope (`buildScopedItemFilter`) + read visibility
 * (`buildCallerVisibility`). An unreadable item then looks missing (404), the
 * same as one from another tenant. Pass a precomputed `visibility` to reuse it
 * across many ids of one category. Hook writes (`updateItemFromHook`) act with
 * server authority and do not use this.
 */
export async function buildReadableItemFilter(
    args: Parameters<typeof buildScopedItemFilter>[0] & {
        models: VisibilityReadModels;
        visibility?: CallerVisibility;
    },
): Promise<ScopedItemFilter> {
    const scoped = buildScopedItemFilter(args);
    const visibility = args.visibility ?? (await buildCallerVisibility(args));
    return withCallerVisibility(scoped, visibility);
}

/**
 * Update keys that may fire hook `triggerFields`: the client-sent keys that
 * survived validation and field-permission filtering (a stripped key never
 * reaches the write, so it must not trigger a hook either).
 */
export function listValidatedChangedFields(
    sent: Record<string, unknown>,
    validated: Record<string, unknown>,
): string[] {
    const validatedKeys = new Set(Object.keys(validated));
    return Object.keys(sent).filter((key) => validatedKeys.has(key));
}

/**
 * Returns false only when the config explicitly sets broadcastOnUpdate: false.
 * Absent, undefined, or true all preserve the default broadcast behaviour.
 */
export function shouldBroadcast(cfg: unknown): boolean {
    return readProperty(cfg, "broadcastOnUpdate") !== false;
}

/**
 * Resolves the active tenantId from request body and userTenant fallbacks.
 * Handles all 3 fallback shapes (ObjectId, populated object, string).
 * Throws if all sources are undefined and no fallback is provided.
 */
export function resolveTenantId(
    activeTenant: { _id?: string } | undefined,
    userTenant: { tenantId?: unknown } | null | undefined,
    fallback?: string,
): string {
    const resolved =
        activeTenant?._id ||
        // Not a string for a populated tenant: `_id` is then the ObjectId itself, returned as-is.
        (userTenant?.tenantId as { _id?: string } | undefined)?._id ||
        callOptionalToString(userTenant?.tenantId) ||
        fallback;

    if (!resolved) {
        throw new Error("Could not resolve tenantId from any source");
    }

    return resolved;
}

// Keys whose config value must be a field reference on the deleted item
// (e.g. "from.id": "_id"); other keys (e.g. "from.kind") may hold literals.
const ID_KEY_PATTERN = /(^|\.)(_id|id)$|Id$/;

// Hook filter values must be plain equality matches: a scalar or an ObjectId.
// Arrays (implicit $in), operator objects, populated sub-docs, etc. are not.
// `_bsontype` rather than instanceof so any bson copy's ObjectId is accepted.
function isEqualityValue(value: unknown): boolean {
    const t = typeof value;
    if (t === "string" || t === "number" || t === "boolean") return true;
    return (
        value !== null &&
        t === "object" &&
        (value as { _bsontype?: unknown })._bsontype === "ObjectId"
    );
}

/**
 * Resolves a config-declared hook filter against an item. String values that
 * name a field of the item are replaced by that field's value; other strings
 * are literals. Returns null (fail closed) when an id key can't be resolved,
 * any value (resolved or literal) is not a scalar/ObjectId (arrays would act as
 * $in, objects as operators or sub-document matches), or nothing references
 * the item, so a missing field never turns into a broad "match every row of
 * this kind" filter. Does not add tenantId; callers pin the tenant.
 */
export function resolveHookFilter(
    hookFilter: Record<string, unknown> | undefined,
    item: unknown,
): Record<string, unknown> | null {
    if (!hookFilter || typeof hookFilter !== "object") return null;
    const filter: Record<string, unknown> = {};
    let references = 0;
    for (const [key, value] of Object.entries(hookFilter)) {
        const resolved =
            typeof value === "string" ? getByPathStrict(item, value) : undefined;
        if (resolved !== undefined && resolved !== null) {
            if (!isEqualityValue(resolved)) return null;
            filter[key] = resolved;
            references++;
        } else if (ID_KEY_PATTERN.test(key)) {
            return null;
        } else {
            if (!isEqualityValue(value)) return null;
            filter[key] = value;
        }
    }
    if (references === 0) return null;
    return filter;
}

/**
 * Builds the filter for an afterDelete `deleteItem` cascade (see
 * resolveHookFilter). Returns null to skip the cascade. tenantId is always
 * added last.
 */
export function buildCascadeDeleteFilter(
    hookFilter: Record<string, unknown> | undefined,
    item: unknown,
    tenantId: string,
): Record<string, unknown> | null {
    if (!isObjectIdString(tenantId)) return null;
    const filter = resolveHookFilter(hookFilter, item);
    if (!filter) return null;
    return { ...filter, tenantId };
}

/**
 * Loads one item pinned to the caller's tenant (see buildTenantItemFilter).
 * Returns the document (not an array) or null. getDataFromDb is injected.
 */
/** `getDataFromDb` as findTenantItem calls it; `TDoc` is the stored row shape. */
export type TenantItemRead<TDoc> = (args: {
    category: string;
    data: Filter;
    models: Models<ReadModel>;
    modelKey?: string;
}) => Promise<readonly TDoc[] | TDoc | null>;

function isRowList<TDoc>(rows: readonly TDoc[] | TDoc | null): rows is readonly TDoc[] {
    return Array.isArray(rows);
}

export async function findTenantItem<TDoc = DataRecord>({
    category,
    id,
    tenantId,
    userId,
    models,
    modelKey,
    getDataFromDb,
}: {
    category: string;
    id: unknown;
    tenantId: string;
    userId?: unknown;
    models: Models<ReadModel>;
    modelKey?: string;
    getDataFromDb: TenantItemRead<TDoc>;
}): Promise<TDoc | null> {
    const filter = buildTenantItemFilter({ category, id, tenantId, userId });
    const rows = await getDataFromDb({ category, data: { ...filter }, models, modelKey });
    return (isRowList(rows) ? rows[0] : rows) ?? null;
}

/**
 * Merges userToken + userTenant into the shape expected by lifecycle hooks.
 * Does not mutate either input.
 * Replaces: { ...userToken, userTenant: { ...((userTenant && userTenant) || {}) } }
 * which appears 9× across create and update.
 */
export function buildUserContext(
    userToken: unknown,
    userTenant: HookUserTenant | null | undefined,
): HookUserContext {
    return {
        // The verified session token (an object); its claims become the context's fields.
        ...(isRecord(userToken) ? userToken : undefined),
        userTenant: { ...((userTenant && userTenant) || {}) },
    };
}

/**
 * Emits a realtime event for a primary item change (not for hook side-effects).
 * Checks cfgForCat.scopeField:
 *   - If set → broadcastRealtimeEvent with targetUserTenantId (user-scoped)
 *   - Otherwise → secureBroadcast (tenant-wide, notification only)
 *
 * Required params per event:
 *   - "itemCreated": `item` required (scopeField source). `patch` unused.
 *   - "itemUpdated": `item` required (scopeField source, already-fetched updated doc).
 *                    `patch` required (forwarded as the change payload).
 *   - "itemDeleted": `item` required (pre-deletion snapshot, scopeField source). `patch` unused.
 */
export async function broadcastItemEvent(opts: {
    event:
        | "category:itemCreated"
        | "category:itemUpdated"
        | "category:itemDeleted";
    category: string;
    itemId: string;
    tenantId: string;
    /** The category config (`broadcastOnUpdate`, `data.scopeField` are read). */
    cfgForCat:
        | {
              readonly broadcastOnUpdate?: boolean;
              readonly data?: { readonly scopeField?: string; readonly [key: string]: unknown };
          }
        | null
        | undefined;
    item: unknown;
    patch?: unknown;
}): Promise<void> {
    const { event, category, itemId, tenantId, cfgForCat, item, patch } = opts;

    if (!shouldBroadcast(cfgForCat)) return;

    const scopeField = cfgForCat?.data?.scopeField;

    // Runs after the write committed: a down realtime server must not fail the request.
    await runPostCommit(`broadcast ${event}`, async () => {
        const scopeOwner = scopeField ? readProperty(item, scopeField) : undefined;
        if (scopeField && scopeOwner) {
            await broadcastRealtimeEvent({
                event,
                category,
                itemId,
                item,
                tenantId,
                patch,
                // Sent as JSON: an ObjectId owner serializes to the same id string.
                targetUserTenantId: callOptionalToString(scopeOwner),
            });
        } else {
            await secureBroadcast({
                event,
                category,
                itemId,
                tenantId,
            });
        }
    });
}
