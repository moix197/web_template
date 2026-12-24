import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { withTrustLabel } from "../utils/trustLabel.js";

// ---------------------------------------------------------------------------
// Env var documentation — curated from apps/base-app/.env.example
// No actual values are stored here — only descriptions.
// ---------------------------------------------------------------------------

interface EnvEntry {
    name: string;
    group: string;
    description: string;
    required: boolean;
    publiclyExposed: boolean;  // true when name starts with NEXT_PUBLIC_
}

export const ENV_DOCUMENTATION: EnvEntry[] = [
    // ---- Auth ---------------------------------------------------------------
    {
        name: "GOOGLE_CLIENT_ID",
        group: "Auth",
        description: "Google OAuth client ID for NextAuth Google provider.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "GOOGLE_CLIENT_SECRET",
        group: "Auth",
        description: "Google OAuth client secret for NextAuth Google provider.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "APP_SECRET",
        group: "Auth",
        description: "One root secret (openssl rand -hex 32; >=32 chars, >=8 distinct characters). Each internal secret that is unset (session, WS_SECRET (app and realtime server derive the same value; both need the same APP_SECRET), CRON_SECRET off Vercel, HEALTH_SECRET, EMAIL_INTEGRATION_STATE_SECRET, and PAYMENT_ENCRYPTION_KEY/_SALT as a pair when both are unset) is derived from it with HKDF-SHA256; an explicitly set variable always wins. A rejected value derives nothing. Never change it on a live deployment (sessions and derived-key data are lost). Print derived values with `npm run secrets:print -- --i-understand-this-prints-secrets`. Accessor: @moix197/helpers/src/server/appSecrets.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "NEXTAUTH_SECRET",
        group: "Auth",
        description: "Secret used by NextAuth.js to sign and encrypt JWTs and session cookies. Also used by requireUserWithRole in @moix197/auth. Required unless APP_SECRET is set. Resolution: AUTH_SECRET, then NEXTAUTH_SECRET, then derived from APP_SECRET when both are unset.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "BASE_URL",
        group: "Auth",
        description: "Canonical base URL of the Next.js application (e.g. http://localhost:3000). Used for OAuth callbacks and internal links.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "NEXTAUTH_URL",
        group: "Auth",
        description: "Canonical URL for NextAuth.js. Must match BASE_URL in most deployments.",
        required: true,
        publiclyExposed: false,
    },

    // ---- Database -----------------------------------------------------------
    {
        name: "DB_CONN_STRING",
        group: "Database",
        description: "MongoDB connection string (e.g. mongodb://localhost:27017). For production use a replica set URI.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "DB_NAME",
        group: "Database",
        description: "MongoDB database name to connect to.",
        required: true,
        publiclyExposed: false,
    },

    // ---- Storage ------------------------------------------------------------
    {
        name: "STORAGE_ENVIROMENT",
        group: "Storage",
        description: "Storage provider key (e.g. 'supabase'). Controls which file storage adapter is used.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "NEXT_PUBLIC_SUPABASE_URL",
        group: "Storage",
        description: "Supabase project URL, exposed to the browser for client-side Supabase calls.",
        required: true,
        publiclyExposed: true,
    },
    {
        name: "NEXT_PUBLIC_SUPABASE_ANON_KEY",
        group: "Storage",
        description: "Supabase anonymous (public) API key, safe to expose to the browser.",
        required: true,
        publiclyExposed: true,
    },
    {
        name: "SUPABASE_SERVICE_ROLE_KEY",
        group: "Storage",
        description: "Supabase service role key with admin-level access. Backend only — never expose to the browser.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "NEXT_PUBLIC_IMAGE_BASE_URL",
        group: "Storage",
        description: "Base URL for signed file URLs in Supabase storage. Used to construct image/file links in the UI.",
        required: false,
        publiclyExposed: true,
    },
    {
        name: "UPLOADS_ROOT_PATH",
        group: "Storage",
        description: "Root path prefix used when organizing uploads within the storage bucket.",
        required: false,
        publiclyExposed: false,
    },

    // ---- Email (SES) --------------------------------------------------------
    {
        name: "AWS_SES_ACCESS_KEY_ID",
        group: "Email (SES)",
        description: "AWS IAM access key ID with SES send permissions. Used by @moix197/mailer.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "AWS_SES_SECRET_ACCESS_KEY",
        group: "Email (SES)",
        description: "AWS IAM secret access key paired with AWS_SES_ACCESS_KEY_ID.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "AWS_SES_REGION",
        group: "Email (SES)",
        description: "AWS region where SES is configured (e.g. us-east-2).",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "SMTP_URL",
        group: "Email (SES)",
        description: "SMTP transport URL (smtp:// or smtps://). Alternative to the AWS_SES_* triple; use Mailpit locally.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "EMAIL_FROM",
        group: "Email (SES)",
        description: "Verified SES sender address used as the From header for all outgoing emails.",
        required: true,
        publiclyExposed: false,
    },

    // ---- WebSocket ----------------------------------------------------------
    {
        name: "WS_PORT",
        group: "WebSocket",
        description: "Port for the Socket.io realtime server (@moix197/realtime-server). Default: 4001.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "WS_SECRET",
        group: "WebSocket",
        description: "Shared secret used to authenticate connections between the Next.js app and the WebSocket process (min 32 chars). Required unless APP_SECRET is set: when unset, the app and the realtime server derive the same value from APP_SECRET. An explicit value always wins.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "REALTIME_URL",
        group: "WebSocket",
        description: "Internal URL of the WebSocket server, used by the Next.js backend to emit events server-side.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "NEXT_PUBLIC_REALTIME_WS_URL",
        group: "WebSocket",
        description: "WebSocket server URL exposed to the browser for client-side Socket.io connections.",
        required: true,
        publiclyExposed: true,
    },
    {
        name: "NEXT_PUBLIC_API_URL",
        group: "WebSocket",
        description: "Next.js API base URL exposed to the browser. Used by client components to call API routes.",
        required: true,
        publiclyExposed: true,
    },

    // ---- Payments -----------------------------------------------------------
    {
        name: "PAYMENT_ENCRYPTION_KEY",
        group: "Payments",
        description: "AES encryption key for storing payment credentials at rest; optional as a pair: derived from APP_SECRET when both are unset; keep them set on existing deployments (existing ciphertexts). Setting only one of the pair disables encryption (credential writes throw).",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "PAYMENT_ENCRYPTION_SALT",
        group: "Payments",
        description: "Salt used alongside PAYMENT_ENCRYPTION_KEY for credential encryption; optional as a pair: derived from APP_SECRET when both are unset; keep them set on existing deployments (existing ciphertexts). Setting only one of the pair disables encryption (credential writes throw).",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "MERCADOPAGO_WEBHOOK_URL",
        group: "Payments",
        description: "Public-facing URL registered with MercadoPago to receive payment webhook events.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "PAYPAL_WEBHOOK_ID",
        group: "Payments",
        description: "PayPal webhook ID used to verify incoming PayPal webhook signatures.",
        required: false,
        publiclyExposed: false,
    },

    // ---- Redis/Queue --------------------------------------------------------
    {
        name: "REDIS_HOST",
        group: "Redis/Queue",
        description: "Redis hostname for BullMQ job queues (@moix197/queue). Use 'redis' when running via Docker Compose.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "REDIS_PORT",
        group: "Redis/Queue",
        description: "Redis port for BullMQ. Default: 6379.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "ENABLE_QUEUE_WORKERS",
        group: "Redis/Queue",
        description: "Set to 'true' to start BullMQ workers in staging/production. Default false for local development.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "QUEUE_CONCURRENCY_SUBSCRIPTION",
        group: "Redis/Queue",
        description: "Number of concurrent subscription queue jobs. Default: 5.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "QUEUE_CONCURRENCY_EMAIL",
        group: "Redis/Queue",
        description: "Number of concurrent email queue jobs. Default: 10.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "QUEUE_CONCURRENCY_NOTIFICATION",
        group: "Redis/Queue",
        description: "Number of concurrent notification queue jobs. Default: 10.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "QUEUE_CONCURRENCY_SCHEDULED",
        group: "Redis/Queue",
        description: "Number of concurrent scheduled task queue jobs. Default: 5.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "QUEUE_MAX_RETRIES",
        group: "Redis/Queue",
        description: "Maximum number of retry attempts for a failed queue job. Default: 3.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "QUEUE_BACKOFF_DELAY",
        group: "Redis/Queue",
        description: "Backoff delay in milliseconds between job retry attempts. Default: 5000.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "QUEUE_SUBSCRIPTION_CRON",
        group: "Redis/Queue",
        description: "Cron expression controlling how often the subscription renewal queue job runs. Default: every 15 minutes.",
        required: false,
        publiclyExposed: false,
    },

    // ---- AI -----------------------------------------------------------------
    {
        name: "AI_LLM_API_KEY",
        group: "AI",
        description: "API key for the LLM provider (DeepSeek or any OpenAI-compatible API). Used by @moix197/ai-email.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "AI_LLM_BASE_URL",
        group: "AI",
        description: "Base URL of the LLM provider API (e.g. https://api.deepseek.com).",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "AI_LLM_CLASSIFICATION_MODEL",
        group: "AI",
        description: "Model identifier used for email intent classification.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "AI_LLM_DRAFT_MODEL",
        group: "AI",
        description: "Model identifier used for AI email draft generation.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "AI_CONFIDENCE_THRESHOLD",
        group: "AI",
        description: "Minimum confidence score (0–1) required to accept an AI classification result. Default: 0.7.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "AI_MAX_DRAFT_RETRIES",
        group: "AI",
        description: "Maximum number of draft generation retries on low-confidence or error responses. Default: 4.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "AI_RATE_LIMIT_MAX",
        group: "AI",
        description: "Maximum number of AI API calls allowed within the rate limit window. Default: 10.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "AI_RATE_LIMIT_DURATION",
        group: "AI",
        description: "Rate limit window duration in milliseconds. Default: 60000 (1 minute).",
        required: false,
        publiclyExposed: false,
    },

    // ---- Scheduled Jobs -----------------------------------------------------
    {
        name: "ENABLE_NOTIFICATION_DIGEST",
        group: "Scheduled Jobs",
        description: "The daily summary email of unread notifications. 'false' switches it off. Default: true.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON",
        group: "Scheduled Jobs",
        description: "When the daily summary job runs (UTC). A person gets at most one summary per UTC day however often it runs; the later runs retry failed sends. Default: '*/15 9-11 * * *'.",
        required: false,
        publiclyExposed: false,
    },

    // ---- System Bootstrap ---------------------------------------------------
    {
        name: "SYSTEM_OWNER_EMAIL",
        group: "System Bootstrap",
        description: "Email address of the system owner account. Used during initial seed to create the root user.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "SYSTEM_OWNER_NAME",
        group: "System Bootstrap",
        description: "Display name of the system owner account.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "SYSTEM_USER_IMAGE",
        group: "System Bootstrap",
        description: "Avatar image URL for the system owner account.",
        required: false,
        publiclyExposed: false,
    },
    {
        name: "SYSTEM_TENANT_SLUG",
        group: "System Bootstrap",
        description: "URL slug for the root System Tenant. Used to identify it across the platform.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "NEXT_PUBLIC_SYSTEM_TENANT_SLUG",
        group: "System Bootstrap",
        description: "Public mirror of SYSTEM_TENANT_SLUG, exposed to the browser so the dashboard layout can conditionally render system-admin nav entries.",
        required: true,
        publiclyExposed: true,
    },
    {
        name: "SYSTEM_TENANT_NAME",
        group: "System Bootstrap",
        description: "Display name for the root System Tenant.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "SYSTEM_TENANT_ID",
        group: "System Bootstrap",
        description: "MongoDB ObjectId of the root System Tenant. Used to scope system.X queries and bootstrap ownership.",
        required: true,
        publiclyExposed: false,
    },
    {
        name: "SYSTEM_DEFAULT_PLAN_ID",
        group: "System Bootstrap",
        description: "MongoDB ObjectId of the default plan assigned to new tenants during onboarding.",
        required: true,
        publiclyExposed: false,
    },

    // ---- GitHub -------------------------------------------------------------
    {
        name: "GITHUB_PACKAGES_KEY",
        group: "GitHub",
        description: "GitHub personal access token with read:packages scope. Required to install private @moix197/* npm packages from GitHub Packages.",
        required: true,
        publiclyExposed: false,
    },
];

// ---------------------------------------------------------------------------
// Intentional-omission allowlist
// ---------------------------------------------------------------------------
// Real runtime env vars that are deliberately NOT documented in
// ENV_DOCUMENTATION above. The env doc guard test (envResources.test.ts) uses
// this set so it can distinguish a known, intentional gap from genuine drift
// (a new active var in .env.example that nobody documented).
//
// Currently this covers only the two vars that ship COMMENTED OUT in
// apps/base-app/.env.example — they are real runtime knobs, but optional and
// inactive by default, so they are intentionally left out of the curated docs.
// There are no documented-but-not-in-example vars at this time.
export const ENV_DOC_INTENTIONAL_OMISSIONS = new Set<string>([
    // Optional local-dev override for MercadoPago back_url (commented out in
    // .env.example — only needed behind an HTTPS tunnel during local dev).
    "PAYMENTS_PUBLIC_BASE_URL",
    // Production/staging Mongo connection string (commented out in .env.example
    // — the active connection is DB_CONN_STRING + DB_NAME).
    "MONGO_URI",
]);

// ---------------------------------------------------------------------------
// Resource registration
// ---------------------------------------------------------------------------

export function registerEnvResources(server: McpServer): void {
    server.resource("env-documentation", "env://documentation", async (_uri) => {
        const groups = [...new Set(ENV_DOCUMENTATION.map((e) => e.group))];

        const payload = withTrustLabel(
            {
                description: "Environment variable documentation curated from apps/base-app/.env.example. No actual values are stored — descriptions only.",
                groups,
                variables: ENV_DOCUMENTATION,
                totalCount: ENV_DOCUMENTATION.length,
                requiredCount: ENV_DOCUMENTATION.filter((e) => e.required).length,
                publicCount: ENV_DOCUMENTATION.filter((e) => e.publiclyExposed).length,
            },
            "static-curated",
            "high"
        );

        return {
            contents: [
                {
                    uri: "env://documentation",
                    text: JSON.stringify(payload, null, 2),
                    mimeType: "application/json",
                },
            ],
        };
    });
}
