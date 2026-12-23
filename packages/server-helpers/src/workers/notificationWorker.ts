import { QueueManager } from "@moix197/queue/server";
import type { QueueJob } from "@moix197/queue";
import { getByPathStrict } from "@moix197/helpers/src/utils";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import {
    interpolateString,
    setNestedValue,
    type DataRecord,
    type FromDbLookup,
    type HookNotification,
    type HookRecipients,
} from "@moix197/helpers";
import type { DbModel, InsertModel, Models, ReadFilterInput } from "@moix197/db/server";
import { buildTenantPinnedRead, type HookRead } from "../tenantPinnedRead";
import {
    buildNotifications,
    getUserDisplay,
} from "../../notificationHelpers";
import { localizeFieldsForTenant } from "../localizeFieldsForTenant";
import { buildLookupFilter } from "../lookupFilter";

export const NOTIFICATION_QUEUE = "notifications";

export interface NotificationJobData {
    itemData: DataRecord;
    hookConfig: {
        recipients: HookRecipients;
        notification: HookNotification;
        fromDbValues?: readonly FromDbLookup[];
    };
    userContext: {
        senderId?: string;
        senderDisplay?: { name?: string; email?: string } | null;
        tenantId?: string;
    };
    /**
     * Optional idempotency key. When provided, included on each built
     * notification and paired with the partial unique compound index
     * `(recipientId, deduplicationKey)` on the notifications collection.
     * Use for notifications that may be re-enqueued (e.g. after stall recovery
     * or worker retries).
     */
    deduplicationKey?: string;
}

/** Models the worker reaches: inserts (`notifications`) and single-document lookups. */
export type NotificationModels = Models<InsertModel & Pick<DbModel, "findOne">>;

/** `addItemToDb` as the worker calls it (one notification record). */
export type NotificationInsert = (args: {
    category: string;
    data: object;
    models: NotificationModels;
}) => Promise<unknown>;

/** `checkIfItemExistsOnDb` as the worker calls it (lookups by filter, not found -> null). */
export type NotificationLookup = (args: {
    category: string;
    data: ReadFilterInput;
    models: NotificationModels;
    skipNotFound: boolean;
}) => Promise<unknown>;

export interface NotificationWorkerConfig {
    models: NotificationModels;
    addItemToDb: NotificationInsert;
    checkIfItemExistsOnDb: NotificationLookup;
}

/**
 * The job's tenant: the item's own `tenantId`, else the enqueuing user's
 * (both server-set when the job was queued). Throws when neither is a valid id.
 */
function requireJobTenantId(data: NotificationJobData): string {
    // An empty / malformed item tenantId falls back to the enqueuing user's.
    const itemTenantId = idToString(data.itemData.tenantId);
    const tenantId = isObjectIdString(itemTenantId) ? itemTenantId : data.userContext.tenantId;
    if (!isObjectIdString(tenantId)) {
        throw new Error("[NotificationWorker] Job has no tenantId: fromDbValues lookups cannot be tenant-pinned.");
    }
    return tenantId;
}

/**
 * Enrich itemData with values fetched from referenced collections.
 * Specific to the config hook path — `fromDbValues` lets a hook pull in
 * denormalized fields (e.g. project title) before interpolation. Ids come
 * from item values, so every lookup is pinned to the job's tenant.
 */
async function enrichItemDataFromDb(
    itemData: DataRecord,
    fromDbValues: NonNullable<NotificationJobData["hookConfig"]["fromDbValues"]>,
    tenantId: string,
    checkIfItemExistsOnDb: NotificationWorkerConfig["checkIfItemExistsOnDb"],
    models: NotificationModels,
): Promise<DataRecord> {
    const enriched: DataRecord = { ...itemData };
    const pinnedRead = buildTenantPinnedRead(checkIfItemExistsOnDb, tenantId);

    for (const item of fromDbValues) {
        const { filter, missing } = buildLookupFilter(undefined, item.dynamicData, (path) => enriched[path]);
        // Optional enrichment (skipNotFound): a missing key skips the lookup.
        if (missing.length) continue;
        const categoryName = item.name.includes("{")
            ? interpolateString(item.name, enriched)
            : item.name;

        const result = await pinnedRead({
            category: categoryName,
            data: filter,
            models,
            skipNotFound: true,
        });
        if (!result) continue;

        for (const v of item.valuesToUse) {
            const resolved = getByPathStrict(result, v.value);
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
    models: NotificationModels,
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
    let enrichedData: DataRecord = { ...itemData };
    if (hookConfig.fromDbValues?.length) {
        enrichedData = await enrichItemDataFromDb(
            enrichedData,
            hookConfig.fromDbValues,
            requireJobTenantId(data),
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
    const getCb: HookRead = (args) =>
        checkIfItemExistsOnDb({
            category: args.category,
            data: args.data,
            models,
            skipNotFound: args.skipNotFound ?? true,
        });

    const notifConfig = hookConfig.notification;
    const localizedPayload = await localizeFieldsForTenant(
        notifConfig,
        ["title", "message"],
        // Unchecked: string or ObjectId; only used as the `_id` of the tenant lookup.
        enrichedData.tenantId as string,
        { getDataFromDb: getCb, models },
    );
    const records = await buildNotifications({
        recipients: hookConfig.recipients,
        notification: {
            title: localizedPayload.title,
            message: localizedPayload.message,
            type: notifConfig.type || "info",
            priority: notifConfig.priority || "normal",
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
        } catch (err: unknown) {
            // Duplicate key on (recipientId, deduplicationKey) partial unique
            // index means the notification has already been delivered — silently
            // skip. Matches the idempotency guarantee described in the plan.
            if (readProperty(err, "code") === 11000) {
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
        async (job: QueueJob<NotificationJobData>) => {
            const jobData = job.data;
            console.log(`[NotificationWorker] Processing job ${job.id}`);
            await processNotificationJob(jobData, config);
        },
    );

    console.log("[NotificationWorker] Worker registered on queue:", NOTIFICATION_QUEUE);
}
