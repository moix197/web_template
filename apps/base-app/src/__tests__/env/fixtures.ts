import type { EnvMap } from "../../config/env/schema";

// 36 chars, 20+ distinct: passes isUsableAppSecret
export const USABLE_APP_SECRET = "Zx9-Kq2_Lm4+Rt7=Wv1.Bn6~Hc3,Fd8/Ys5";

/** Valid self-hosted production baseline: no issues at all. */
export function makeEnv(overrides: Record<string, string | undefined> = {}): EnvMap {
    return {
        NODE_ENV: "production",
        DB_CONN_STRING: "mongodb://localhost:27017",
        DB_NAME: "app",
        APP_SECRET: USABLE_APP_SECRET,
        SMTP_URL: "smtp://user:pass@smtp.example.com:587",
        EMAIL_FROM: "noreply@example.com",
        NEXTAUTH_URL: "https://app.example.com",
        NEXT_PUBLIC_APP_URL: "https://app.example.com",
        REDIS_HOST: "redis",
        ENABLE_QUEUE_WORKERS: "true",
        NEXT_PUBLIC_REALTIME_DRIVER: "none",
        UPLOADS_ROOT_PATH: "/data/uploads",
        AI_LLM_API_KEY: "ai-key",
        AI_LLM_BASE_URL: "https://llm.example.com",
        GMAIL_CLIENT_ID: "gmail-client-id",
        GMAIL_CLIENT_SECRET: "gmail-client-secret",
        GMAIL_REDIRECT_URI: "https://app.example.com/api/gmail/callback",
        GMAIL_PUBSUB_TOPIC: "projects/p/topics/t",
        GMAIL_PUBSUB_AUDIENCE: "https://app.example.com/api/gmail/push",
        GMAIL_PUBSUB_SERVICE_ACCOUNT: "pubsub@p.iam.gserviceaccount.com",
        EMAIL_INTEGRATION_STATE_SECRET: "email-state-secret-0123456789abcdef-xyz",
        EMAIL_ENCRYPTION_KEY: "email-encryption-key-0123456789abcdef-xyz",
        EMAIL_ENCRYPTION_SALT: "email-encryption-salt-0123456789abcdef-xyz",
        ...overrides,
    };
}

/** The README "Environment Variables" production block. */
export const readmeProdEnv: EnvMap = {
    NODE_ENV: "production",
    DB_CONN_STRING: "mongodb+srv://u:p@cluster.example.net",
    DB_NAME: "app",
    GOOGLE_CLIENT_ID: "gid",
    GOOGLE_CLIENT_SECRET: "gsecret",
    NEXTAUTH_SECRET: "a-long-enough-secret-value",
    NEXTAUTH_URL: "https://app.example.com",
    AWS_SES_ACCESS_KEY_ID: "akid",
    AWS_SES_SECRET_ACCESS_KEY: "aws-secret",
    AWS_SES_REGION: "us-east-1",
    EMAIL_FROM: "noreply@example.com",
    ENABLE_QUEUE_WORKERS: "true",
    REDIS_HOST: "redis",
    REDIS_PORT: "6379",
    QUEUE_CONCURRENCY_EMAIL: "5",
    QUEUE_MAX_RETRIES: "3",
    PAYMENT_ENCRYPTION_KEY: "enc-key-value",
    PAYMENT_ENCRYPTION_SALT: "enc-salt-value",
    SYSTEM_TENANT_ID: "0123456789abcdef01234567",
    UPLOADS_ROOT_PATH: "/data/uploads",
};
