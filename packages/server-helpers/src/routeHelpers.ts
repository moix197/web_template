import { broadcastRealtimeEvent, buildDataScopeFilter, getByPath } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import { runPostCommit } from "./postCommit";

/**
 * Tenant id from the membership returned by requireUserWithRole (populated or not).
 * Prefer this over client-sent activeTenant for DB filters.
 */
export function getMembershipTenantId(userTenant: any): string {
    const tenantId = idToString(userTenant?.tenantId);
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
    userTenant: any;
    userToken: any;
}): ScopedItemFilter {
    const base = buildTenantItemFilter({
        category,
        id,
        tenantId: getMembershipTenantId(userTenant),
        userId: userToken?.id,
    });
    if (category === "tenants" || category === "users") return base;
    return buildDataScopeFilter(cfgForCat, userTenant, userToken, base) as ScopedItemFilter;
}

/**
 * Returns false only when the config explicitly sets broadcastOnUpdate: false.
 * Absent, undefined, or true all preserve the default broadcast behaviour.
 */
export function shouldBroadcast(cfg: unknown): boolean {
    return (cfg as any)?.broadcastOnUpdate !== false;
}

/**
 * Resolves the active tenantId from request body and userTenant fallbacks.
 * Handles all 3 fallback shapes (ObjectId, populated object, string).
 * Throws if all sources are undefined and no fallback is provided.
 */
export function resolveTenantId(
    activeTenant: { _id?: string } | undefined,
    userTenant: { tenantId?: { _id?: string } | string } | null,
    fallback?: string,
): string {
    const resolved =
        activeTenant?._id ||
        (userTenant?.tenantId as { _id?: string } | undefined)?._id ||
        (userTenant?.tenantId as any)?.toString?.() ||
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
    item: any,
): Record<string, unknown> | null {
    if (!hookFilter || typeof hookFilter !== "object") return null;
    const filter: Record<string, unknown> = {};
    let references = 0;
    for (const [key, value] of Object.entries(hookFilter)) {
        const resolved =
            typeof value === "string" ? getByPath(item, value) : undefined;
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
    item: any,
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
export async function findTenantItem({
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
    models: any;
    modelKey?: string;
    getDataFromDb: (args: any) => Promise<any>;
}): Promise<any | null> {
    const filter = buildTenantItemFilter({ category, id, tenantId, userId });
    const rows = await getDataFromDb({ category, data: { ...filter }, models, modelKey });
    return (Array.isArray(rows) ? rows[0] : rows) ?? null;
}

/**
 * Merges userToken + userTenant into the shape expected by lifecycle hooks.
 * Does not mutate either input.
 * Replaces: { ...userToken, userTenant: { ...((userTenant && userTenant) || {}) } }
 * which appears 9× across create and update.
 */
export function buildUserContext(
    userToken: any,
    userTenant: any | null,
): any {
    return {
        ...userToken,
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
    cfgForCat: any;
    item: any;
    patch?: any;
}): Promise<void> {
    const { event, category, itemId, tenantId, cfgForCat, item, patch } = opts;

    if (!shouldBroadcast(cfgForCat)) return;

    const scopeField = cfgForCat?.data?.scopeField;

    // Runs after the write committed: a down realtime server must not fail the request.
    await runPostCommit(`broadcast ${event}`, async () => {
        if (scopeField && item?.[scopeField]) {
            await broadcastRealtimeEvent({
                event,
                category,
                itemId,
                item,
                tenantId,
                patch,
                targetUserTenantId: item[scopeField],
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
