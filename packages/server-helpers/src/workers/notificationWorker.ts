import { QueueManager } from "@moix197/queue/server";
import {
    getByPath,
    interpolateString,
    setNestedValue,
} from "@moix197/helpers";
import {
    buildNotifications,
    getUserDisplay,
} from "../../notificationHelpers";
import { localizeFieldsForTenant } from "../localizeFieldsForTenant";

export const NOTIFICATION_QUEUE = "notifications";

export interface NotificationJobData {
    itemData: Record<string, any>;
    hookConfig: {
        recipients: any;
        notification: {
            title: string | { en: string; es: string };
            message: string | { en: string; es: string };
            type?: string;
            priority?: string;
            linkTo: {
                category: string;
                itemId: string;
            };
        };
        fromDbValues?: Array<{
            name: string;
            dynamicData?: Array<{ key: string; value: string }>;
            valuesToUse: Array<{ key: string; value: string }>;
        }>;
    };
    userContext: {
        senderId?: string;
        senderDisplay?: { name?: string; email?: string } | null;
        tenantId?: string;
    };
    /**
     * Optional idempotency key. When provided, included on each built
     * notification and paired with the sparse unique compound index
     * `(recipientId, deduplicationKey)` on the notifications collection.
     * Use for notifications that may be re-enqueued (e.g. after stall recovery
     * or worker retries).
     */
    deduplicationKey?: string;
}

export interface NotificationWorkerConfig {
    models: any;
    addItemToDb: (args: any) => Promise<any>;
    checkIfItemExistsOnDb: (args: any) => Promise<any>;
}

/**
 * Enrich itemData with values fetched from referenced collections.
 * Specific to the config hook path — `fromDbValues` lets a hook pull in
 * denormalized fields (e.g. project title) before interpolation.
 */
async function enrichItemDataFromDb(
    itemData: Record<string, any>,
    fromDbValues: NonNullable<NotificationJobData["hookConfig"]["fromDbValues"]>,
    checkIfItemExistsOnDb: NotificationWorkerConfig["checkIfItemExistsOnDb"],
    models: any,
): Promise<Record<string, any>> {
    const enriched: Record<string, any> = { ...itemData };

    for (const item of fromDbValues) {
        const filter: Record<string, any> = {};
        if (item.dynamicData) {
            for (const dd of item.dynamicData) {
                filter[dd.key] = enriched[dd.value];
            }
        }
        const categoryName = item.name.includes("{")
            ? interpolateString(item.name, enriched)
            : item.name;

        const result = await checkIfItemExistsOnDb({
            category: categoryName,
            data: filter,
            models,
            skipNotFound: true,
        });
        if (!result) continue;

        for (const v of item.valuesToUse) {
            const resolved = getByPath(result, v.value);
            if (resolved !== undefined) {
                setNestedValue(enriched, v.key, resolved);
            }
        }
    }

    return enriched;
}

/**
 * Resolve the effective sender for a notification job. Prefers the sender
 * display already attached to the job payload (set when the job was enqueued
 * from a request with a live user context). Falls back to a DB lookup only
 * when the payload carries a senderId with no display.
 */
async function resolveJobSender(
    userContext: NotificationJobData["userContext"],
    models: any,
): Promise<{
    id: string | null;
    display: { name?: string; email?: string } | null;
}> {
    if (!userContext.senderId) {
        return { id: null, display: null };
    }
    const display =
        userContext.senderDisplay ??
        (await getUserDisplay(userContext.senderId, models));
    return { id: userContext.senderId, display };
}

/**
 * Process a notification job — shared by worker AND inline fallback.
 *
 * 1. Enrich itemData with fromDbValues lookups (data is committed by now)
 * 2. Resolve sender context
 * 3. Delegate recipient resolution + interpolation + record building to
 *    `buildNotifications`
 * 4. Insert one notification per built record
 */
export async function processNotificationJob(
    data: NotificationJobData,
    config: NotificationWorkerConfig,
): Promise<void> {
    const { itemData, hookConfig, userContext, deduplicationKey } = data;
    const { models, addItemToDb, checkIfItemExistsOnDb } = config;

    // 1. Enrich itemData with fromDbValues
    let enrichedData: Record<string, any> = { ...itemData };
    if (hookConfig.fromDbValues?.length) {
        enrichedData = await enrichItemDataFromDb(
            enrichedData,
            hookConfig.fromDbValues,
            checkIfItemExistsOnDb,
            models,
        );
    }

    // Preserve legacy fallback: if the enriched item has no tenantId (can
    // happen with loosely-shaped payloads), borrow it from userContext so
    // the notification still lands on the right tenant.
    if (!enrichedData.tenantId && userContext.tenantId) {
        enrichedData.tenantId = userContext.tenantId;
    }

    // 2. Resolve sender
    const sender = await resolveJobSender(userContext, models);

    // 3. Build notification records via the shared helper
    const getCb = (args: any) =>
        checkIfItemExistsOnDb({
            category: args.category,
            data: args.data,
            models,
            skipNotFound: args.skipNotFound ?? true,
        });

    const notifConfig = hookConfig.notification;
    const localizedPayload = await localizeFieldsForTenant(
        notifConfig as Record<string, unknown>,
        ["title", "message"],
        enrichedData.tenantId as string,
        { getDataFromDb: getCb, models },
    );
    const records = await buildNotifications({
        recipients: hookConfig.recipients,
        notification: {
            title: localizedPayload.title as string,
            message: localizedPayload.message as string,
            type: (notifConfig.type as any) || "info",
            priority: (notifConfig.priority as any) || "normal",
            linkTo: notifConfig.linkTo,
        },
        itemValues: enrichedData,
        sender,
        deduplicationKey,
        models,
        getDataFromDb: getCb,
    });

    if (records.length === 0) {
        console.warn(
            "[NotificationWorker] No recipients found for notification",
        );
        return;
    }

    // 4. Insert one notification per record. Individual failures log but do
    //    not block other inserts — matches prior best-effort semantics.
    for (const record of records) {
        try {
            await addItemToDb({
                category: "notifications",
                data: record,
                models,
            });
        } catch (err: any) {
            // Duplicate key on (recipientId, deduplicationKey) sparse unique
            // index means the notification has already been delivered — silently
            // skip. Matches the idempotency guarantee described in the plan.
            if (err?.code === 11000) {
                console.log(
                    `[NotificationWorker] Duplicate notification skipped for recipient ${record.recipientId} (deduplicationKey: ${record.deduplicationKey})`,
                );
                continue;
            }
            console.error(
                `[NotificationWorker] Failed to insert notification for recipient ${record.recipientId}:`,
                err,
            );
        }
    }

    console.log(
        `[NotificationWorker] Notification sent to ${records.length} recipient(s)`,
    );
}

/**
 * Initialize the notification worker — follows DI pattern from existing workers.
 * Call once at app startup (in setupWorkers.ts).
 */
export function initializeNotificationWorker(config: NotificationWorkerConfig): void {
    QueueManager.registerWorker(
        NOTIFICATION_QUEUE,
        async (job: any) => {
            const jobData = job.data as NotificationJobData;
            console.log(`[NotificationWorker] Processing job ${job.id}`);
            await processNotificationJob(jobData, config);
        },
    );

    console.log("[NotificationWorker] Worker registered on queue:", NOTIFICATION_QUEUE);
}
