import { OAuth2Client } from "google-auth-library";
import { decodePubSubPayload, enqueueEmailIngest } from "@moix197/email-integrations/server";
import { logger, sanitizeObject } from "@moix197/observability/server";

export interface HandleGmailPushDeps {
    getDataFromDb: Function;
    models: any;
    pubsubAudience: string;
}

export async function handleGmailPush(
    rawBody: string,
    authHeader: string | null,
    deps: HandleGmailPushDeps
): Promise<{ status: number }> {
    const { pubsubAudience, models } = deps;

    // 1. Verify OIDC token
    if (!authHeader?.startsWith("Bearer ")) {
        logger.warn("[GmailWebhook] Missing or invalid Authorization header");
        return { status: 200 };
    }

    const idToken = authHeader.slice("Bearer ".length);
    const authClient = new OAuth2Client();
    try {
        await authClient.verifyIdToken({ idToken, audience: pubsubAudience });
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
