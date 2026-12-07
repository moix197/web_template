import { isConnected } from "@moix197/helpers";
import { renewWatch } from "./providers/gmail/watchManager";
import type { EmailIntegration, GetDataFromDbFn, ModelRegistry, UpdateItemFromDbFn } from "./types";

export interface RenewExpiringWatchesConfig {
    getDataFromDb: GetDataFromDbFn;
    updateItemFromDb: UpdateItemFromDbFn;
    models: ModelRegistry;
}

/**
 * Find all connected integrations with watchExpiry within the next 24 hours
 * and renew their Gmail Pub/Sub watch subscriptions.
 *
 * Processes all matching integrations; logs and continues on per-integration errors.
 */
export async function renewExpiringWatches(
    config: RenewExpiringWatchesConfig
): Promise<void> {
    const { getDataFromDb, updateItemFromDb, models } = config;

    const cutoff = new Date(Date.now() + 24 * 60 * 60 * 1000); // now + 24h

    const integrations = await getDataFromDb<EmailIntegration>({
        category: "emailIntegrations",
        data: { watchExpiry: { $lt: cutoff } },
        models,
        unbounded: true, // cron sweep: must see every row, not DB_MAX_QUERY_LIMIT
    });

    if (!integrations || integrations.length === 0) {
        console.log("[RenewExpiringWatches] No integrations due for renewal");
        return;
    }

    for (const integration of integrations) {
        if (!isConnected(integration.status)) {
            console.log(
                `[RenewExpiringWatches] Skipping disconnected integration ${integration._id}`
            );
            continue;
        }

        try {
            const watchResult = await renewWatch(integration.credentials);
            // Cross-tenant sweep: the write is pinned to the integration's own tenant.
            await updateItemFromDb({
                category: "emailIntegrations",
                id: integration._id.toString(),
                data: {
                    historyId: watchResult.historyId,
                    watchExpiry: watchResult.watchExpiry,
                },
                models,
                filterValues: { tenantId: integration.tenantId },
            });
            console.log(
                `[RenewExpiringWatches] Renewed watch for integration ${integration._id}, expires ${watchResult.watchExpiry.toISOString()}`
            );
        } catch (err) {
            console.error(
                `[RenewExpiringWatches] Failed to renew watch for integration ${integration._id}:`,
                err
            );
            // Continue with remaining integrations
        }
    }
}
