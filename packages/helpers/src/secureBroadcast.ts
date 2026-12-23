const CHANGE_TYPE_BY_EVENT = {
    "category:itemCreated": "created",
    "category:itemUpdated": "updated",
    "category:itemDeleted": "deleted",
} as const;

/**
 * Secure broadcast wrapper - broadcasts minimal notification data only
 * No sensitive data is broadcast - clients refetch via API which enforces all security layers
 *
 * Security layers enforced by API on refetch:
 * 1. System Access (NextAuth)
 * 2. Tenant Access (userTenants membership)
 * 3. Permission-Based Access (role registry permissions)
 * 4. Visibility Access (visibility rules)
 * 5. Membership Access (direct item memberships)
 * 6. Field-Level Access (fieldPermissions in role registry)
 */
export async function secureBroadcast({
    event,
    category,
    itemId,
    tenantId,
}: {
    event:
        | "category:itemCreated"
        | "category:itemUpdated"
        | "category:itemDeleted";
    category: string;
    itemId: string;
    tenantId: string;
}) {
    const { broadcastRealtimeEvent } = await import("./realtimeBroadcast");

    // Extract change type from event name
    const changeType = CHANGE_TYPE_BY_EVENT[event];

    // Broadcast minimal notification - NO item data, NO patch data
    await broadcastRealtimeEvent({
        event: "category:itemChanged", // Single unified event
        category,
        itemId,
        tenantId,
        payload: {
            category,
            id: itemId,
            changeType,
            timestamp: new Date().toISOString(),
        },
    });

    console.log(
        `[SecureBroadcast] Notification broadcast for ${category}:${itemId} (${changeType})`
    );
}
