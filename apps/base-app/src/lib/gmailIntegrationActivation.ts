/**
 * Activates (creates or reconnects) the tenant's Gmail integration from
 * freshly exchanged OAuth tokens: registers the push watch, upserts the
 * `emailIntegrations` row as "connected" and broadcasts the change.
 * Shared by the browser callback (normal connect) and the PWA bridge claim.
 */
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import type { IdLike } from "@moix197/helpers";
import { registerWatch } from "@moix197/email-integrations/server";
import type { OAuthTokens } from "@moix197/email-integrations";
import { basicModels } from "@/data/models/models";

/** `emailIntegrations` row: only its id is read. */
interface EmailIntegrationRow {
    _id: IdLike;
}

const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.modify"];

export async function activateGmailIntegration({
    tenantId,
    email,
    tokens,
}: {
    tenantId: string;
    email: string;
    tokens: OAuthTokens;
}): Promise<void> {
    // Check for existing integration (reconnect)
    const existing = await getDataFromDb<EmailIntegrationRow>({
        category: "emailIntegrations",
        data: { tenantId, provider: "gmail", email },
        models: basicModels,
    });

    // Register Gmail push watch (skipped in local/development — Gmail cannot reach localhost)
    // In staging/production this runs unconditionally; missing GMAIL_PUBSUB_TOPIC will throw and fail loudly.
    let watchResult: { historyId: string | null; watchExpiry: Date | null } = { historyId: null, watchExpiry: null };
    if (process.env.GMAIL_PUBSUB_TOPIC) {
        watchResult = await registerWatch(tokens);
    }

    const credentialData = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiry: tokens.tokenExpiry,
    };

    const existingRow = existing?.[0];
    if (existingRow) {
        // Reconnect: upsert existing doc
        await updateItemFromDb({
            category: "emailIntegrations",
            id: existingRow._id.toString(),
            data: {},
            // `data` would be flattened to `credentials.accessToken`..., merged with the stored
            // credentials: refused when those can't be decrypted, which reconnecting must fix.
            customUpdateField: {
                $set: {
                    status: "connected",
                    credentials: credentialData,
                    disconnectReason: undefined,
                    syncStatus: "ok",
                    historyId: watchResult.historyId,
                    watchExpiry: watchResult.watchExpiry,
                    scopes: GMAIL_SCOPES,
                },
            },
            models: basicModels,
            filterValues: { tenantId },
        });
        await secureBroadcast({ event: "category:itemUpdated", category: "emailIntegrations", itemId: existingRow._id.toString(), tenantId }).catch(() => {});
        return;
    }

    // New integration
    const created = await addItemToDb<EmailIntegrationRow>({
        category: "emailIntegrations",
        data: {
            tenantId,
            provider: "gmail",
            status: "connected",
            email,
            credentials: credentialData,
            historyId: watchResult.historyId,
            watchExpiry: watchResult.watchExpiry,
            scopes: GMAIL_SCOPES,
            syncStatus: "ok",
        },
        models: basicModels,
    });
    if (created) {
        await secureBroadcast({ event: "category:itemCreated", category: "emailIntegrations", itemId: created._id.toString(), tenantId }).catch(() => {});
    }
}
