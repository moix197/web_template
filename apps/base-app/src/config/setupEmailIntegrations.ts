import { setEmailIntegrationsConfig } from "@moix197/email-integrations/config";

export function setupEmailIntegrations(): void {
    setEmailIntegrationsConfig({
        gmail: {
            clientId: process.env.GMAIL_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID ?? "",
            clientSecret: process.env.GMAIL_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET ?? "",
            redirectUri: process.env.GMAIL_REDIRECT_URI ?? "",
            pubsubTopic: process.env.GMAIL_PUBSUB_TOPIC ?? "",
            pubsubAudience: process.env.GMAIL_PUBSUB_AUDIENCE ?? "",
            pubsubServiceAccount: process.env.GMAIL_PUBSUB_SERVICE_ACCOUNT ?? "",
        },
        stateSecret: process.env.EMAIL_INTEGRATION_STATE_SECRET ?? "",
        encryptionKey: process.env.EMAIL_ENCRYPTION_KEY ?? "",
        encryptionSalt: process.env.EMAIL_ENCRYPTION_SALT ?? "",
    });
}
