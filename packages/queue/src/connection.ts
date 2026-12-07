import Redis from "ioredis";
import type { RedisOptions } from "ioredis";
import { logger } from "@moix197/observability/server";
import { getQueueConfig } from "./config";

// ============================================================================
// Redis Connection Singleton
// ============================================================================
// Stored on globalThis so Next.js API routes and instrumentation share the
// same connection across webpack bundle contexts (same pattern as QueueManager).

const globalForRedis = global as typeof globalThis & {
    __redisConnection?: Redis | null;
    __redisShuttingDown?: boolean;
};

let redisConnection: Redis | null = globalForRedis.__redisConnection ?? null;
let isShuttingDown = globalForRedis.__redisShuttingDown ?? false;

/**
 * Get or create Redis connection (singleton pattern).
 * Without options, uses the env-derived queue config (REDIS_URL or REDIS_HOST/PORT).
 */
export const getRedisConnection = (
    options: RedisOptions = getQueueConfig().redis
): Redis => {
    redisConnection = globalForRedis.__redisConnection ?? null;
    isShuttingDown = globalForRedis.__redisShuttingDown ?? false;

    if (redisConnection) {
        const status = redisConnection.status;
        if (status !== "end" && status !== "close") {
            return redisConnection;
        }
    }

    if (isShuttingDown) {
        throw new Error(
            "Cannot create Redis connection while shutting down"
        );
    }

    redisConnection = new Redis({
        ...options,
        maxRetriesPerRequest: null, // Required for BullMQ
        enableReadyCheck: false,
        retryStrategy(times: number) {
            const delay = Math.min(times * 50, 2000);
            logger.info(`[Queue] Redis reconnecting`, { delay, attempt: times });
            return delay;
        },
    });
    globalForRedis.__redisConnection = redisConnection;

    redisConnection.on("connect", () => {
        logger.info("[Queue] Redis connection established");
    });

    redisConnection.on("ready", () => {
        logger.info("[Queue] Redis connection ready");
    });

    redisConnection.on("error", (err) => {
        logger.error("[Queue] Redis connection error", { error: err.message });
    });

    redisConnection.on("close", () => {
        logger.info("[Queue] Redis connection closed");
    });

    redisConnection.on("reconnecting", () => {
        logger.info("[Queue] Redis reconnecting...");
    });

    return redisConnection;
};

/**
 * Close Redis connection gracefully
 */
export const closeRedisConnection = async (): Promise<void> => {
    redisConnection = globalForRedis.__redisConnection ?? null;

    if (!redisConnection) {
        logger.info("[Queue] No Redis connection to close");
        return;
    }

    isShuttingDown = true;
    globalForRedis.__redisShuttingDown = true;

    try {
        logger.info("[Queue] Closing Redis connection...");
        await redisConnection.quit();
        redisConnection = null;
        globalForRedis.__redisConnection = null;
        logger.info("[Queue] Redis connection closed successfully");
    } catch (error) {
        logger.error("[Queue] Error closing Redis connection", { error: String(error) });
        if (redisConnection) {
            redisConnection.disconnect();
            redisConnection = null;
            globalForRedis.__redisConnection = null;
        }
    } finally {
        isShuttingDown = false;
        globalForRedis.__redisShuttingDown = false;
    }
};

/**
 * Get current connection status
 */
export const getConnectionStatus = (): string => {
    redisConnection = globalForRedis.__redisConnection ?? null;
    if (!redisConnection) {
        return "disconnected";
    }
    return redisConnection.status;
};

/**
 * Check if Redis connection is healthy
 */
export const isRedisHealthy = async (): Promise<boolean> => {
    redisConnection = globalForRedis.__redisConnection ?? null;
    if (!redisConnection || redisConnection.status !== "ready") {
        return false;
    }

    try {
        await redisConnection.ping();
        return true;
    } catch (error) {
        logger.error("[Queue] Redis health check failed", { error: String(error) });
        return false;
    }
};
