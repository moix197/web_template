import { google } from "googleapis";
import { QueueManager } from "@moix197/queue/server";
import { EMAIL_INGEST_QUEUE } from "../constants";
import { buildGmailOAuth2Client } from "../providers/gmail/client";
import { refreshAccessToken } from "../providers/gmail/oauth";
import { registerWatch } from "../providers/gmail/watchManager";
import { fetchHistorySince } from "../providers/gmail/historyFetcher";
import { normalizeMessage } from "../providers/gmail/messageNormalizer";
import { notifyDisconnected } from "../providers/gmail/notifyDisconnected";
import { needsRefresh } from "../helpers/token";
import { isAutomatedEmail } from "../helpers/isAutomatedEmail";
import { renewExpiringWatches } from "../renewExpiringWatches";
import { runConfigActions, executeSideEffects } from "@moix197/server-helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

export interface EmailIngestWorkerConfig {
    getDataFromDb: Function;
    updateItemFromDb: Function;
    addItemToDb: Function;
    sendEmails: Function;
    models: any;
    afterNewHooks?: any[];
    ingestionFilters?: {
        hardExcludeLabels: string[];
        softExcludeLabels: string[];
    };
}

async function processEmailIngest(
    job: any,
    config: EmailIngestWorkerConfig
): Promise<void> {
    const { integrationId, historyId: pushHistoryId } = job.data;
    const { getDataFromDb, updateItemFromDb, addItemToDb, sendEmails, models, afterNewHooks, ingestionFilters } = config;
    const excludedLabels = [
        ...(ingestionFilters?.hardExcludeLabels ?? ["SPAM", "TRASH"]),
        ...(ingestionFilters?.softExcludeLabels ?? []),
    ];

    // 1. Load integration
    const integrations = await getDataFromDb({
        category: "emailIntegrations",
        data: { _id: integrationId, status: "connected" },
        models,
    });

    if (!integrations || integrations.length === 0) {
        console.warn(`[EmailIngestWorker] Integration ${integrationId} not found or disconnected`);
        return;
    }

    const integration = integrations[0];
    const tenantId = integration.tenantId.toString();
    let credentials = integration.credentials;

    // 2. Renew watch if lapsed
    if (integration.watchExpiry && new Date(integration.watchExpiry) < new Date()) {
        console.log(`[EmailIngestWorker] Watch lapsed for ${integrationId}, renewing inline`);
        try {
            const watchResult = await registerWatch(credentials);
            await updateItemFromDb({
                category: "emailIntegrations",
                id: integrationId,
                data: { historyId: watchResult.historyId, watchExpiry: watchResult.watchExpiry },
                models,
                filterValues: { tenantId },
            });
            integration.historyId = watchResult.historyId;
        } catch (err) {
            console.error(`[EmailIngestWorker] Inline watch renewal failed for ${integrationId}:`, err);
        }
    }

    // 3. Refresh token if needed
    if (needsRefresh(credentials.tokenExpiry)) {
        const refreshResult = await refreshAccessToken(credentials.refreshToken);
        if (refreshResult.ok === false) {
            if (refreshResult.permanent) {
                await updateItemFromDb({
                    category: "emailIntegrations",
                    id: integrationId,
                    data: { status: "disconnected", disconnectReason: "token_revoked" },
                    models,
                    filterValues: { tenantId },
                });
                await notifyDisconnected(tenantId, integration.email, {
                    getDataFromDb,
                    sendEmails,
                    models,
                });
                return; // Permanent failure — do not retry
            }
            throw new Error(`Token refresh failed (transient): ${refreshResult.error}`);
        }
        credentials = refreshResult.tokens;
        await updateItemFromDb({
            category: "emailIntegrations",
            id: integrationId,
            data: { credentials },
            models,
            filterValues: { tenantId },
        });
    }

    // 4. Fetch history
    const startHistoryId = integration.historyId ?? pushHistoryId;
    const historyResult = await fetchHistorySince(credentials, startHistoryId, excludedLabels);

    if (historyResult.watchUpdate) {
        await updateItemFromDb({
            category: "emailIntegrations",
            id: integrationId,
            data: {
                historyId: historyResult.watchUpdate.historyId,
                watchExpiry: historyResult.watchUpdate.watchExpiry,
                syncStatus: historyResult.watchUpdate.syncStatus,
            },
            models,
            filterValues: { tenantId },
        });
        if (historyResult.watchUpdate.syncStatus === "syncError") {
            throw new Error(`[EmailIngestWorker] Watch sync error for ${integrationId}`);
        }
        return; // needsResync — no messages to process this cycle
    }

    // 5. Fetch, normalize, and insert each message
    const oauth2Client = buildGmailOAuth2Client();
    oauth2Client.setCredentials({
        access_token: credentials.accessToken,
        refresh_token: credentials.refreshToken,
    });
    const gmail = google.gmail({ version: "v1", auth: oauth2Client });

    for (const messageId of historyResult.messageIds) {
        const msgRes = await gmail.users.messages.get({
            userId: "me",
            id: messageId,
            format: "full",
        });

        const normalized = normalizeMessage(msgRes.data, pushHistoryId);

        const automatedCheck = isAutomatedEmail(normalized);
        if (automatedCheck.automated) {
            console.log(`[EmailIngestWorker] Discarding automated email ${messageId} — reason: ${automatedCheck.reason}, from: ${normalized.from?.email}`);
            continue;
        }

        try {
            const inserted = await addItemToDb({
                category: "incomingEmails",
                data: {
                    tenantId,
                    integrationId,
                    integrationEmail: integration.email,
                    provider: "gmail",
                    ingestionStatus: "ingested",
                    ...normalized,
                },
                models,
            });

            if (inserted) {
                await secureBroadcast({
                    event: "category:itemCreated",
                    category: "incomingEmails",
                    itemId: inserted._id.toString(),
                    tenantId,
                }).catch(() => {});
            }

            if (inserted && afterNewHooks) {
                const hookResult = await runConfigActions({
                    config: afterNewHooks,
                    values: inserted,
                    getCb: getDataFromDb as (args: any) => Promise<any>,
                    models,
                });
                await executeSideEffects(hookResult.sideEffects, { itemData: inserted, models });
            }
        } catch (err: any) {
            if (err?.code === 11000) {
                console.log(`[EmailIngestWorker] Duplicate message ${messageId}, skipping`);
            } else {
                throw err;
            }
        }
    }

    // 6. Advance historyId + clear any prior sync error
    await updateItemFromDb({
        category: "emailIntegrations",
        id: integrationId,
        data: { historyId: pushHistoryId, syncStatus: "ok" },
        models,
        filterValues: { tenantId },
    });
}

export function initializeEmailIngestWorker(config: EmailIngestWorkerConfig): void {
    QueueManager.registerWorker(
        EMAIL_INGEST_QUEUE,
        async (job: any) => {
            const jobType = job.data.type ?? job.data.jobType;
            console.log(`[EmailIngestWorker] Processing job ${job.id}, type: ${jobType}`);

            if (jobType === "EMAIL_INGEST") {
                await processEmailIngest(job, config);
            } else if (jobType === "gmail-watch-renewal") {
                await renewExpiringWatches({
                    getDataFromDb: config.getDataFromDb,
                    updateItemFromDb: config.updateItemFromDb,
                    models: config.models,
                });
            } else {
                console.warn(`[EmailIngestWorker] Unknown job type: ${jobType}`);
            }
        }
    );
}
