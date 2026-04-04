import { QueueManager } from "@moix197/queue/server";
import {
    getByPath,
    interpolateString,
    setNestedValue,
} from "@moix197/helpers";
import {
    resolveNotificationRecipients,
    getUserDisplay,
} from "../../notificationHelpers";

export const NOTIFICATION_QUEUE = "notifications";

export interface NotificationJobData {
    itemData: Record<string, any>;
    hookConfig: {
        recipients: any;
        notification: {
            title: string;
            message: string;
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
}

export interface NotificationWorkerConfig {
    models: any;
    addItemToDb: (args: any) => Promise<any>;
    checkIfItemExistsOnDb: (args: any) => Promise<any>;
}

/**
 * Process a notification job — shared by worker AND inline fallback.
 *
 * 1. Enrich itemData with fromDbValues lookups (data is committed by now)
 * 2. Resolve recipients
 * 3. Interpolate title/message
 * 4. Insert one notification per recipient
 */
export async function processNotificationJob(
    data: NotificationJobData,
    config: NotificationWorkerConfig,
): Promise<void> {
    const { itemData, hookConfig, userContext } = data;
    const { models, addItemToDb, checkIfItemExistsOnDb } = config;

    // 1. Enrich itemData with fromDbValues
    const enrichedData: Record<string, any> = { ...itemData };

    if (hookConfig.fromDbValues?.length) {
        for (const item of hookConfig.fromDbValues) {
            const tempData: Record<string, any> = {};
            if (item.dynamicData) {
                for (const dd of item.dynamicData) {
                    tempData[dd.key] = enrichedData[dd.value];
                }
            }
            const categoryName = item.name.includes("{")
                ? interpolateString(item.name, enrichedData)
                : item.name;

            const result = await checkIfItemExistsOnDb({
                category: categoryName,
                data: tempData,
                models,
                skipNotFound: true,
            });
            if (result) {
                for (const v of item.valuesToUse) {
                    const resolved = getByPath(result, v.value);
                    if (resolved !== undefined) {
                        setNestedValue(enrichedData, v.key, resolved);
                    }
                }
            }
        }
    }

    // 2. Resolve recipients
    const getCb = (args: any) =>
        checkIfItemExistsOnDb({
            category: args.category,
            data: args.data,
            models,
            skipNotFound: args.skipNotFound ?? true,
        });

    // Build a minimal user object for resolveNotificationRecipients
    const userProxy = userContext.senderId
        ? { userTenant: { _id: userContext.senderId, tenantId: userContext.tenantId } }
        : undefined;

    const recipientIds = await resolveNotificationRecipients(
        hookConfig.recipients,
        enrichedData,
        userProxy,
        models,
        getCb,
    );

    if (recipientIds.length === 0) {
        console.warn(
            "[NotificationWorker] No recipients found for notification",
        );
        return;
    }

    // 3. Resolve sender display
    const senderDisplay = userContext.senderDisplay
        ?? await getUserDisplay(userContext.senderId!, models);

    // 4. Interpolate notification content
    const notifConfig = hookConfig.notification;
    const title = interpolateString(notifConfig.title, enrichedData);
    const message = interpolateString(notifConfig.message, enrichedData);
    const linkCategory = interpolateString(
        notifConfig.linkTo.category,
        enrichedData,
    );
    const linkItemId = getByPath(enrichedData, notifConfig.linkTo.itemId);

    // 5. Insert one notification per recipient
    for (const recipientId of recipientIds) {
        const recipientDisplay = await getUserDisplay(recipientId, models);

        await addItemToDb({
            category: "notifications",
            data: {
                tenantId:
                    enrichedData.tenantId || userContext.tenantId,
                recipientId,
                recipientDisplay,
                senderId: userContext.senderId,
                senderDisplay,
                title,
                message,
                type: notifConfig.type || "info",
                priority: notifConfig.priority || "normal",
                relatedItem: {
                    category: linkCategory,
                    itemId: linkItemId,
                    itemTitle:
                        getByPath(enrichedData, "title") ||
                        getByPath(enrichedData, "name") ||
                        "",
                },
                read: false,
                createdAt: new Date(),
            },
            models,
        });
    }

    console.log(
        `[NotificationWorker] Notification sent to ${recipientIds.length} recipient(s)`,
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
