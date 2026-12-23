import { OAuth2Client } from "google-auth-library";
import { isRecord, readProperty } from "@moix197/helpers";
import { decodePubSubPayload, enqueueEmailIngest } from "@moix197/email-integrations/server";
import { logger, sanitizeObject } from "@moix197/observability/server";
import type { Models, ReadModel } from "@moix197/db/server";

/** The fields of a connected `emailIntegrations` row read here. */
interface ConnectedIntegrationRef {
    _id: { toString(): string };
    tenantId?: { toString(): string } | null;
}

export interface HandleGmailPushDeps {
    getDataFromDb: (args: {
        category: string;
        data: Record<string, unknown>;
        models: Models<ReadModel>;
    }) => Promise<Array<ConnectedIntegrationRef> | null | undefined>;
    models: Models<ReadModel>;
    pubsubAudience: string;
    // Service account the Pub/Sub push subscription authenticates as
    pubsubServiceAccount: string;
}

export async function handleGmailPush(
    rawBody: string,
    authHeader: string | null,
    deps: HandleGmailPushDeps
): Promise<{ status: number }> {
    const { pubsubAudience, pubsubServiceAccount, models } = deps;

    // 1. Verify OIDC token (fail closed when the expected audience/sender are not configured)
    if (!pubsubAudience || !pubsubServiceAccount) {
        logger.error("[GmailWebhook] GMAIL_PUBSUB_AUDIENCE or GMAIL_PUBSUB_SERVICE_ACCOUNT not configured; rejecting push");
        return { status: 200 };
    }

    if (!authHeader?.startsWith("Bearer ")) {
        logger.warn("[GmailWebhook] Missing or invalid Authorization header");
        return { status: 200 };
    }

    const idToken = authHeader.slice("Bearer ".length);
    const authClient = new OAuth2Client();
    try {
        const ticket = await authClient.verifyIdToken({ idToken, audience: pubsubAudience });
        const claims = ticket?.getPayload();
        if (claims?.email !== pubsubServiceAccount || claims?.email_verified !== true) {
            logger.warn("[GmailWebhook] OIDC token not issued for the configured Pub/Sub service account");
            return { status: 200 };
        }
    } catch (err) {
        logger.warn("[GmailWebhook] OIDC verification failed", { error: String(err) });
        return { status: 200 };
    }

    // 2. Decode Pub/Sub payload
    let emailAddress: string;
    let historyId: string;
    try {
        const body: unknown = JSON.parse(rawBody);
        const data = readProperty(readProperty(body, "message"), "data") ?? "";
        if (typeof data !== "string") throw new TypeError("Pub/Sub message data is not a string");
        const message = decodePubSubPayload(data);
        emailAddress = message.emailAddress;
        historyId = message.historyId;
    } catch (err) {
        logger.warn("[GmailWebhook] Failed to decode Pub/Sub payload", { error: String(err) });
        return { status: 200 };
    }

    // 3. Resolve integration by email address
    try {
        const integrations = await deps.getDataFromDb({
            category: "emailIntegrations",
            data: { email: emailAddress, status: "connected" },
            models,
        });

        if (!integrations || integrations.length === 0) {
            logger.warn(
                "[GmailWebhook] No connected integration for email address",
                sanitizeLogContext({ email: emailAddress }),
            );
            return { status: 200 };
        }

        // The same mailbox can be connected by several tenants: each gets its own job.
        await enqueueForEachIntegration(integrations, historyId);
    } catch (err) {
        logger.error("[GmailWebhook] Error resolving integrations", { error: String(err) });
        // Always 200 — non-2xx triggers aggressive Pub/Sub retries
    }

    return { status: 200 };
}

/** `sanitizeObject` for a log context; it returns an object for an object. */
function sanitizeLogContext(context: Record<string, unknown>): Record<string, unknown> {
    const sanitized = sanitizeObject(context);
    return isRecord(sanitized) ? sanitized : {};
}

/**
 * One ingest job per connected integration of the mailbox, pinned to that
 * integration's tenant. enqueueEmailIngest's per-integration jobId dedupes a
 * redelivered push (same integration + historyId) while it is queued/running.
 * A failure for one integration does not skip the others.
 */
async function enqueueForEachIntegration(
    integrations: ConnectedIntegrationRef[],
    historyId: string,
): Promise<void> {
    const seen = new Set<string>();
    for (const integration of integrations) {
        const integrationId = integration._id.toString();
        const tenantId = integration.tenantId?.toString();
        if (seen.has(integrationId) || !tenantId) continue;
        seen.add(integrationId);
        try {
            await enqueueEmailIngest(integrationId, historyId, tenantId);
        } catch (err) {
            logger.error("[GmailWebhook] Error enqueuing job", { integrationId, error: String(err) });
        }
    }
}
