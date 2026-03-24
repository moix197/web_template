import type { QueueConfig, AddJobOptions, TenantFairnessConfig } from "./types";

// ============================================================================
// Queue Names Registry
// ============================================================================

export const QUEUE_NAMES = {
    SUBSCRIPTION: "subscriptions",
    EMAIL: "emails",
    NOTIFICATION: "notifications",
    CLEANUP: "cleanup",
    SCHEDULED: "scheduled",
    EMAIL_INGEST: "email_ingest",
    AI_PIPELINE: "ai_pipeline",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

// ============================================================================
// Default Queue Configuration
// ============================================================================

export const getQueueConfig = (): QueueConfig => {
    return {
        redis: {
            // Docker service name (docker-compose.yml sets REDIS_HOST=redis)
            // For local dev without Docker, set REDIS_HOST=localhost in .env
            host: process.env.REDIS_HOST || "redis",
            port: parseInt(process.env.REDIS_PORT || "6379"),
            // Containerized Redis has no password, db defaults to 0, no TLS
            maxRetriesPerRequest: null, // Required for BullMQ
            enableReadyCheck: false,
        },
        workers: {
            subscription: {
                concurrency: parseInt(
                    process.env.QUEUE_CONCURRENCY_SUBSCRIPTION || "5",
                ),
            },
            email: {
                concurrency: parseInt(
                    process.env.QUEUE_CONCURRENCY_EMAIL || "10",
                ),
                limiter: {
                    max: 100, // Max 100 emails
                    duration: 60000, // Per minute
                },
            },
            notification: {
                concurrency: parseInt(
                    process.env.QUEUE_CONCURRENCY_NOTIFICATION || "10",
                ),
            },
            scheduled: {
                concurrency: parseInt(
                    process.env.QUEUE_CONCURRENCY_SCHEDULED || "5",
                ),
            },
        },
        defaultJobOptions: {
            attempts: parseInt(process.env.QUEUE_MAX_RETRIES || "3"),
            backoff: {
                type: "exponential",
                delay: parseInt(process.env.QUEUE_BACKOFF_DELAY || "5000"), // 5 seconds
            },
            removeOnComplete: {
                age: 86400, // Keep completed jobs for 24 hours
                count: 1000, // Keep max 1000 completed jobs
            },
            removeOnFail: {
                age: 604800, // Keep failed jobs for 7 days
            },
        },
    };
};

// ============================================================================
// Default Job Options
// ============================================================================

export const DEFAULT_JOB_OPTIONS: AddJobOptions = {
    attempts: 3,
    backoff: {
        type: "exponential",
        delay: 5000,
    },
    removeOnComplete: {
        age: 86400, // 24 hours
        count: 1000,
    },
    removeOnFail: {
        age: 604800, // 7 days
    },
};

// ============================================================================
// Tenant Fairness Defaults
// ============================================================================

export const TENANT_FAIRNESS_DEFAULTS: TenantFairnessConfig = {
    maxConcurrentPerTenant: 1,
    delayWhenThrottled: 30_000,
    ttlSeconds: 600,
};

// ============================================================================
// Cron Patterns for Scheduled Jobs
// ============================================================================

export const CRON_PATTERNS = {
    EVERY_1_MINUTES: "*/1 * * * *",
    EVERY_5_MINUTES: "*/5 * * * *",
    EVERY_15_MINUTES: "*/15 * * * *",
    HOURLY: "0 * * * *",
    DAILY: "0 0 * * *",
    WEEKLY: "0 0 * * 0",
} as const;
