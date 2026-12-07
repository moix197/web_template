import { chunkArray, MAX_BULK_UPDATE_IDS } from "@moix197/helpers/src/batchProcessing";

type FetchFn = (input: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

/**
 * Marks notifications read through /api/bulkUpdate, sending at most
 * MAX_BULK_UPDATE_IDS ids per request, one request at a time.
 * Throws on the first failed chunk; earlier chunks stay marked read.
 */
export async function markAllNotificationsRead({
    ids,
    activeTenantId,
    fetchFn = fetch,
}: {
    ids: string[];
    activeTenantId: string;
    fetchFn?: FetchFn;
}): Promise<void> {
    const readAt = new Date().toISOString();
    for (const chunk of chunkArray(ids, MAX_BULK_UPDATE_IDS)) {
        const response = await fetchFn("/api/bulkUpdate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                category: "notifications",
                ids: chunk,
                data: { read: true, readAt },
                activeTenant: { _id: activeTenantId },
            }),
        });
        if (!response.ok) {
            throw new Error(`Marking notifications read failed (${response.status})`);
        }
    }
}
