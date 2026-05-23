import Redis from "ioredis";
import type { RedisOptions } from "ioredis";
import { logger } from "@moix197/observability/server";

// ============================================================================
// Redis Connection Singleton
// ============================================================================

let redisConnection: Redis | null = null;
let isShuttingDown = false;

/**
 * Get or create Redis connection (singleton pattern)
 */
export const getRedisConnection = (options?: RedisOptions): Redis => {
    if (redisConnection && redisConnection.status === "ready") {
        return redisConnection;
    }

    if (isShuttingDown) {
        throw new Error(
            "Cannot create Redis connection while shutting down"
        );
    }

    // Create new connection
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

    // Connection event handlers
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
    if (!redisConnection) {
        logger.info("[Queue] No Redis connection to close");
        return;
    }

    isShuttingDown = true;

    try {
        logger.info("[Queue] Closing Redis connection...");
        await redisConnection.quit();
        redisConnection = null;
        logger.info("[Queue] Redis connection closed successfully");
    } catch (error) {
        logger.error("[Queue] Error closing Redis connection", { error: String(error) });
        // Force disconnect if quit fails
        if (redisConnection) {
            redisConnection.disconnect();
            redisConnection = null;
        }
    } finally {
        isShuttingDown = false;
    }
};

/**
 * Get current connection status
 */
export const getConnectionStatus = (): string => {
    if (!redisConnection) {
        return "disconnected";
    }
    return redisConnection.status;
};

/**
 * Check if Redis connection is healthy
 */
export const isRedisHealthy = async (): Promise<boolean> => {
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
