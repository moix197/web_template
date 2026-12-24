import { isObjectIdString } from "./objectId";
import { readProperty } from "./propertyAccess";
import { getInternalSecret } from "./server/appSecrets";

/** Exactly one target: a user (all tenants, e.g. ban), one tenant membership, or a whole tenant (deleted). */
export type RealtimeDisconnectTarget = { userId: string } | { userTenantId: string } | { tenantId: string };

const DISCONNECT_TIMEOUT_MS = 3000;

/** The shared secret when realtime is enabled, else undefined. */
function realtimeSecret(): string | undefined {
    if (process.env.NEXT_PUBLIC_REALTIME_DRIVER === "none" || !process.env.REALTIME_URL) return undefined;
    return getInternalSecret("WS_SECRET");
}

function toValidTarget(target: RealtimeDisconnectTarget): RealtimeDisconnectTarget | null {
    if ("userId" in target) return isObjectIdString(target.userId) ? { userId: target.userId } : null;
    if ("userTenantId" in target) {
        return isObjectIdString(target.userTenantId) ? { userTenantId: target.userTenantId } : null;
    }
    if ("tenantId" in target) return isObjectIdString(target.tenantId) ? { tenantId: target.tenantId } : null;
    return null;
}

/**
 * Asks the realtime server (POST /disconnect, WS_SECRET auth) to drop the live
 * sockets of a banned user, a changed membership or a deleted tenant. Best effort: never throws,
 * and a clean no-op when realtime is disabled (NEXT_PUBLIC_REALTIME_DRIVER=none
 * or REALTIME_URL unset, or no WS_SECRET (explicit or derived from APP_SECRET)). Returns true only when the server accepted it.
 */
export async function disconnectRealtimeUser(target: RealtimeDisconnectTarget): Promise<boolean> {
    const wsSecret = realtimeSecret();
    if (!wsSecret) return false;
    const body = toValidTarget(target);
    if (!body) {
        console.warn("[RT] disconnect skipped: target is not an ObjectId");
        return false;
    }
    try {
        const resp = await fetch(`${process.env.REALTIME_URL}/disconnect`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-ws-secret": wsSecret },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(DISCONNECT_TIMEOUT_MS),
        });
        if (!resp.ok) console.error("[RT] disconnect failed:", resp.status);
        return resp.ok;
    } catch (error) {
        console.error("[RT] disconnect failed:", readProperty(error, "message"));
        return false;
    }
}
