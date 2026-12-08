import { OAuth2Client } from "google-auth-library";
import { decodePubSubPayload, enqueueEmailIngest } from "@moix197/email-integrations/server";
import { logger, sanitizeObject } from "@moix197/observability/server";
import type { Models, ReadModel } from "@moix197/db/server";

export interface HandleGmailPushDeps {
    getDataFromDb: (args: {
        category: string;
        data: Record<string, unknown>;
        models: Models<ReadModel>;
    }) => Promise<Array<{ _id: { toString(): string } }> | null | undefined>;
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
        const body = JSON.parse(rawBody);
        const message = decodePubSubPayload(body.message?.data ?? "");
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
                sanitizeObject({ email: emailAddress }) as Record<string, unknown>,
            );
            return { status: 200 };
        }

        const integrationId = integrations[0]._id.toString();

        // 4. Enqueue with jobId deduplication + 2s delay
        await enqueueEmailIngest(integrationId, historyId);
    } catch (err) {
        logger.error("[GmailWebhook] Error enqueuing job", { error: String(err) });
        // Always 200 — non-2xx triggers aggressive Pub/Sub retries
    }

    return { status: 200 };
}
