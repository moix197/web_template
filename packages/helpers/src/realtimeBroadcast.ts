let warnedNotConfigured = false;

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
    event:
        | "category:itemCreated"
        | "category:itemUpdated"
        | "category:itemDeleted"
        | "category:itemChanged" // New unified event for notifications
        | "scope:refetch";
    category: string;
    itemId?: string;
    item?: any;
    tenantId: string;
    patch?: any;
    targetUserTenantId?: string;
    targetUserTenantIds?: string[]; // Batch broadcast to multiple users (SECURE)
    payload?: any; // Custom payload for notification-based broadcasts
}): Promise<void> {
    const REALTIME_URL = process.env.REALTIME_URL;
    const WS_SECRET = process.env.WS_SECRET;

    if (!REALTIME_URL || !WS_SECRET) {
        // Expected when realtime is disabled (NEXT_PUBLIC_REALTIME_DRIVER=none); warn once otherwise
        if (!warnedNotConfigured && process.env.NEXT_PUBLIC_REALTIME_DRIVER !== "none") {
            console.warn("[RT] Realtime server not configured (REALTIME_URL/WS_SECRET missing); broadcasts disabled");
            warnedNotConfigured = true;
        }
        return;
    }

    // Use custom payload if provided, otherwise build from item/patch
    const payload: any = customPayload || {
        tenantId,
        category,
        id: itemId,
    };

    // Only add item/patch data if not using custom payload
    if (!customPayload) {
        if (event === "category:itemCreated") {
            payload.item = item;
            payload.createdAt = new Date().toISOString();
        } else if (event === "category:itemUpdated") {
            payload.patch = patch;
            payload.updatedAt = new Date().toISOString();
        } else if (event === "category:itemDeleted") {
            payload.deletedAt = new Date().toISOString();
        } else if (event === "scope:refetch") {
            payload.scope = category; // For refetch, category is the scope to refetch
        }
    }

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
