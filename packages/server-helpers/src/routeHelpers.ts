import { broadcastRealtimeEvent } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";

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
    const scopeField = cfgForCat?.data?.scopeField;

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
}
