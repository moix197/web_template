import type { RedisOptions } from "ioredis";
import type { QueueConfig, AddJobOptions, TenantFairnessConfig } from "./types";

// ============================================================================
// Redis Connection Options
// ============================================================================

/**
 * Redis options from env. REDIS_URL (redis:// or rediss:// for TLS, e.g.
 * Upstash) takes precedence over REDIS_HOST/REDIS_PORT.
 */
export const getRedisOptionsFromEnv = (): RedisOptions => {
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl) {
        const url = new URL(redisUrl);
        const db = parseInt(url.pathname.replace("/", "") || "0");
        return {
            host: url.hostname,
            port: parseInt(url.port || "6379"),
            ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
            ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
            ...(db ? { db } : {}),
            ...(url.protocol === "rediss:" ? { tls: {} } : {}),
        };
    }

    return {
        // Docker service name (docker-compose.yml sets REDIS_HOST=redis)
        // For local dev without Docker, set REDIS_HOST=localhost in .env
        host: process.env.REDIS_HOST || "redis",
        port: parseInt(process.env.REDIS_PORT || "6379"),
        // Containerized Redis has no password, db defaults to 0, no TLS
    };
};

// ============================================================================
// Default Queue Configuration
// ============================================================================

export const getQueueConfig = (): QueueConfig => {
    return {
        redis: {
            ...getRedisOptionsFromEnv(),
            maxRetriesPerRequest: null, // Required for BullMQ
            enableReadyCheck: false,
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
