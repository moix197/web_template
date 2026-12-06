// Webhook replay protection: reject old events and process each provider event id once.

export const PAYPAL_WEBHOOK_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

const DUPLICATE_KEY_ERROR = 11000;

interface WebhookEventKey {
    eventModel: any; // ProcessedWebhookEvent model ({ tenantId, provider, eventId }, unique, TTL on createdAt)
    tenantId: string;
    provider: string;
    eventId: string;
}

/** True when `createTime` is missing, unparseable, or older than `maxAgeMs`. */
export function isWebhookEventStale(
    createTime: string | undefined | null,
    { now = Date.now(), maxAgeMs = PAYPAL_WEBHOOK_MAX_AGE_MS }: { now?: number; maxAgeMs?: number } = {}
): boolean {
    const created = createTime ? Date.parse(createTime) : NaN;
    if (Number.isNaN(created)) return true;
    return now - created > maxAgeMs;
}

/**
 * Atomically records a webhook event id. Returns true for the single caller
 * that inserted it, false when it was already processed (unique index hit).
 */
export async function claimWebhookEvent({ eventModel, tenantId, provider, eventId }: WebhookEventKey): Promise<boolean> {
    if (!eventId) throw new Error("Missing webhook event id");
    try {
        await eventModel.create({ tenantId, provider, eventId });
        return true;
    } catch (error) {
        if ((error as { code?: number })?.code === DUPLICATE_KEY_ERROR) return false;
        throw error;
    }
}

/** Removes a claim so a provider retry can reprocess an event that failed mid-way. */
export async function releaseWebhookEvent({ eventModel, tenantId, provider, eventId }: WebhookEventKey): Promise<void> {
    await eventModel.deleteOne({ tenantId, provider, eventId });
}
