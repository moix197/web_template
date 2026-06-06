import { broadcastRealtimeEvent } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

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
