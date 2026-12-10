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
import { runConfigActions, executeSideEffects, buildTenantPinnedRead } from "@moix197/server-helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import type { QueueJob } from "@moix197/queue";
import { isDuplicateKeyError } from "../helpers/errorFields";
import type { HookAction } from "@moix197/helpers";
import type {
    AddItemToDbFn,
    DbReadQuery,
    DocumentId,
    EmailIngestJobData,
    EmailIngestQueueJobData,
    EmailIntegration,
    GetDataFromDbFn,
    IncomingEmail,
    ModelRegistry,
    SendEmailsFn,
    TenantFeatureCheck,
    UpdateItemFromDbFn,
} from "../types";

export interface EmailIngestWorkerConfig {
    getDataFromDb: GetDataFromDbFn;
    updateItemFromDb: UpdateItemFromDbFn;
    addItemToDb: AddItemToDbFn;
    sendEmails: SendEmailsFn;
    models: ModelRegistry;
    /** incomingEmails `afterNew` hook config, run by runConfigActions. */
    afterNewHooks?: readonly HookAction[];
    ingestionFilters?: {
        hardExcludeLabels: string[];
        softExcludeLabels: string[];
    };
    /** `gmail` feature per tenant; absent = every tenant has it. */
    isTenantFeatureEnabled?: TenantFeatureCheck;
}

async function processEmailIngest(
    jobData: EmailIngestJobData,
    config: EmailIngestWorkerConfig
): Promise<void> {
    const { integrationId, historyId: pushHistoryId, tenantId: jobTenantId } = jobData;
    const { getDataFromDb, updateItemFromDb, addItemToDb, sendEmails, models, afterNewHooks, ingestionFilters } = config;
    const excludedLabels = [
        ...(ingestionFilters?.hardExcludeLabels ?? ["SPAM", "TRASH"]),
        ...(ingestionFilters?.softExcludeLabels ?? []),
    ];

    // 1. Load integration
    const integrations = await getDataFromDb<EmailIntegration>({
        category: "emailIntegrations",
        data: { _id: integrationId, status: "connected", ...(jobTenantId ? { tenantId: jobTenantId } : {}) },
        models,
    });

    if (!integrations || integrations.length === 0) {
        console.warn(`[EmailIngestWorker] Integration ${integrationId} not found or disconnected`);
        return;
    }

    const integration = integrations[0];
    const tenantId = integration.tenantId.toString();
    // Gmail off for the tenant's industry: drop the push (no fetch, no write, no retry).
    if (config.isTenantFeatureEnabled && !(await config.isTenantFeatureEnabled(tenantId))) {
        console.log(`[EmailIngestWorker] Tenant ${tenantId} has gmail off; skipping integration ${integrationId}`);
        return;
    }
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
            const inserted = await addItemToDb<IncomingEmail>({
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
                    // Hook lookups use ids from the (external) email values:
                    // pin them to the integration's tenant.
                    getCb: buildTenantPinnedRead(getDataFromDb, tenantId),
                    models,
                });
                await executeSideEffects(hookResult.sideEffects, { itemData: inserted, models });
            }
        } catch (err) {
            if (isDuplicateKeyError(err)) {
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

/**
 * The renewal sweep's read without the integrations of tenants whose `gmail`
 * feature is off, so their watch lapses. The sweep reads only `emailIntegrations`.
 */
function readFeatureTenantRows(config: EmailIngestWorkerConfig): GetDataFromDbFn {
    const { getDataFromDb, isTenantFeatureEnabled } = config;
    if (!isTenantFeatureEnabled) return getDataFromDb;
    return async <TDoc>(query: DbReadQuery): Promise<TDoc[] | null> => {
        const rows = await getDataFromDb<TDoc & { tenantId: DocumentId }>(query);
        if (!rows) return rows;
        const kept: TDoc[] = [];
        for (const row of rows) {
            if (await isTenantFeatureEnabled(row.tenantId.toString())) kept.push(row);
            else console.log(`[EmailIngestWorker] Tenant ${row.tenantId.toString()} has gmail off; watch not renewed`);
        }
        return kept;
    };
}

/** Scheduled jobs tag the payload with `jobType`, enqueued ingest jobs with `type`. */
function readJobType(data: EmailIngestQueueJobData): string | undefined {
    const tagged: { type?: string; jobType?: string } = data;
    return tagged.type ?? tagged.jobType;
}

function isEmailIngestJob(data: EmailIngestQueueJobData): data is EmailIngestJobData {
    return readJobType(data) === "EMAIL_INGEST";
}

export function initializeEmailIngestWorker(config: EmailIngestWorkerConfig): void {
    QueueManager.registerWorker(
        EMAIL_INGEST_QUEUE,
        async (job: QueueJob<EmailIngestQueueJobData>) => {
            const jobType = readJobType(job.data);
            console.log(`[EmailIngestWorker] Processing job ${job.id}, type: ${jobType}`);

            if (isEmailIngestJob(job.data)) {
                await processEmailIngest(job.data, config);
            } else if (jobType === "gmail-watch-renewal") {
                await renewExpiringWatches({
                    getDataFromDb: readFeatureTenantRows(config),
                    updateItemFromDb: config.updateItemFromDb,
                    models: config.models,
                });
            } else {
                console.warn(`[EmailIngestWorker] Unknown job type: ${jobType}`);
            }
        }
    );
}
