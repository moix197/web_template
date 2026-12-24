/**
 * Registered queue names — single source of truth for admin tooling
 * (queue dashboard, queue inspection routes) that must validate caller
 * input against a known-safe allowlist before issuing Redis commands.
 *
 * IMPORTANT: keep this list in sync with the `*_QUEUE = "..." as const`
 * constants exported by consumer packages:
 *   - packages/mailer/src/constants.ts          → EMAIL_QUEUE, SCHEDULED_QUEUE
 *   - packages/payments/src/constants.ts        → SUBSCRIPTION_QUEUE
 *   - packages/email-integrations/src/constants.ts → EMAIL_INGEST_QUEUE
 *   - packages/ai-email/src/constants.ts        → AI_PIPELINE_QUEUE
 *   - packages/server-helpers/src/workers/notificationWorker.ts → NOTIFICATION_QUEUE
 *
 * Adding a new queue to the platform? Append it here AND export the
 * `as const` constant from the owning package.
 */
export const VALID_QUEUE_NAMES = [
    "emails",
    "scheduled",
    "subscriptions",
    "notifications",
    "ai_pipeline",
    "email_ingest",
] as const;

/** The product folder's jobs. Valid everywhere; only listed by an app that has some. */
export const PRODUCT_QUEUE = "product_jobs" as const;

export type ValidQueueName = (typeof VALID_QUEUE_NAMES)[number] | typeof PRODUCT_QUEUE;

export function isValidQueueName(name: string): name is ValidQueueName {
    return name === PRODUCT_QUEUE || (VALID_QUEUE_NAMES as readonly string[]).includes(name);
}
