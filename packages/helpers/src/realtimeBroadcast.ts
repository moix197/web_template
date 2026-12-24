import { getInternalSecret } from "./server/appSecrets";

let warnedNotConfigured = false;

/** Same limit as `/disconnect`: a hanging realtime server must not hold up the write that broadcasts. */
const BROADCAST_TIMEOUT_MS = 3000;

/** Events the realtime server accepts on POST /broadcast (its own allowlist mirrors this). */
export type RealtimeBroadcastEvent =
    | "category:itemCreated"
    | "category:itemUpdated"
    | "category:itemDeleted"
    | "category:itemChanged" // New unified event for notifications
    | "scope:refetch";

type RealtimePayloadBase = { tenantId: string; category: string; id?: string };

/**
 * Message a client receives (`socket.on(event, payload)`) when the broadcast
 * has no custom payload, discriminated by event name.
 */
export type RealtimeEventMessage =
    | { event: "category:itemCreated"; payload: RealtimePayloadBase & { item: unknown; createdAt: string } }
    | { event: "category:itemUpdated"; payload: RealtimePayloadBase & { patch: unknown; updatedAt: string } }
    | { event: "category:itemDeleted"; payload: RealtimePayloadBase & { deletedAt: string } }
    | { event: "scope:refetch"; payload: RealtimePayloadBase & { scope: string } }
    | { event: "category:itemChanged"; payload: RealtimePayloadBase };

/** JSON object sent as the socket event payload (the server rejects non-objects). */
export type RealtimePayload = Record<string, unknown>;

function buildDefaultMessage(
    event: RealtimeBroadcastEvent,
    base: RealtimePayloadBase,
    item: unknown,
    patch: unknown
): RealtimeEventMessage {
    switch (event) {
        case "category:itemCreated":
            return { event, payload: { ...base, item, createdAt: new Date().toISOString() } };
        case "category:itemUpdated":
            return { event, payload: { ...base, patch, updatedAt: new Date().toISOString() } };
        case "category:itemDeleted":
            return { event, payload: { ...base, deletedAt: new Date().toISOString() } };
        case "scope:refetch":
            // For refetch, category is the scope to refetch
            return { event, payload: { ...base, scope: base.category } };
        case "category:itemChanged":
            return { event, payload: base };
        default: {
            const unhandled: never = event;
            return unhandled;
        }
    }
}

export async function broadcastRealtimeEvent({
    event,
    category,
    itemId,
    item,
    tenantId,
    patch,
    targetUserTenantId,
    targetUserTenantIds,
    payload: customPayload,
}: {
    event: RealtimeBroadcastEvent;
    category: string;
    itemId?: string;
    item?: unknown;
    tenantId: string;
    patch?: unknown;
    targetUserTenantId?: string;
    targetUserTenantIds?: string[]; // Batch broadcast to multiple users (SECURE)
    payload?: RealtimePayload; // Custom payload for notification-based broadcasts
}): Promise<void> {
    const REALTIME_URL = process.env.REALTIME_URL;
    const WS_SECRET = getInternalSecret("WS_SECRET");

    if (!REALTIME_URL || !WS_SECRET) {
        // Expected when realtime is disabled (NEXT_PUBLIC_REALTIME_DRIVER=none); warn once otherwise
        if (!warnedNotConfigured && process.env.NEXT_PUBLIC_REALTIME_DRIVER !== "none") {
            console.warn("[RT] Realtime server not configured (REALTIME_URL or WS_SECRET/APP_SECRET missing); broadcasts disabled");
            warnedNotConfigured = true;
        }
        return;
    }

    // Use custom payload if provided, otherwise build from item/patch
    const payload: RealtimePayload =
        customPayload ||
        buildDefaultMessage(event, { tenantId, category, id: itemId }, item, patch).payload;

    const resp = await fetch(`${REALTIME_URL}/broadcast`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-ws-secret": WS_SECRET,
        },
        body: JSON.stringify({
            tenantId,
            event,
            payload,
            targetUserTenantId,
            targetUserTenantIds, // Batch broadcast support
        }),
        signal: AbortSignal.timeout(BROADCAST_TIMEOUT_MS),
    });

    if (!resp.ok) {
        const text = await resp.text().catch(() => "");
        console.error(
            `[RT] broadcast failed for ${category}:`,
            resp.status,
            text
        );
    }
}
