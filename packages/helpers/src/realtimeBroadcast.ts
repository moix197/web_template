export async function broadcastRealtimeEvent({
    event,
    category,
    itemId,
    item,
    tenantId,
    patch,
    targetUserTenantId,
}: {
    event: "category:itemCreated" | "category:itemUpdated" | "category:itemDeleted";
    category: string;
    itemId: string;
    item?: any;
    tenantId: string;
    patch?: any;
    targetUserTenantId?: string;
}): Promise<void> {
    const REALTIME_URL = process.env.REALTIME_URL;
    const WS_SECRET = process.env.WS_SECRET;

    if (!REALTIME_URL || !WS_SECRET) {
        console.warn("[RT] Realtime server not configured");
        return;
    }

    const payload: any = {
        tenantId,
        category,
        id: itemId,
    };

    if (event === "category:itemCreated") {
        payload.item = item;
        payload.createdAt = new Date().toISOString();
    } else if (event === "category:itemUpdated") {
        payload.patch = patch;
        payload.updatedAt = new Date().toISOString();
    } else if (event === "category:itemDeleted") {
        payload.deletedAt = new Date().toISOString();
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
