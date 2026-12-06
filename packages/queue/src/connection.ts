import Redis from "ioredis";
import type { RedisOptions } from "ioredis";
import { getQueueConfig } from "./config";

// ============================================================================
// Redis Connection Singleton
// ============================================================================

let redisConnection: Redis | null = null;
let isShuttingDown = false;

/**
 * Get or create Redis connection (singleton pattern).
 * Without options, uses the env-derived queue config (REDIS_URL or REDIS_HOST/PORT).
 */
export const getRedisConnection = (
    options: RedisOptions = getQueueConfig().redis
): Redis => {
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
            console.log(`[Queue] Redis reconnecting in ${delay}ms (attempt ${times})`);
            return delay;
        },
    });

    // Connection event handlers
    redisConnection.on("connect", () => {
        console.log("[Queue] Redis connection established");
    });

    redisConnection.on("ready", () => {
        console.log("[Queue] Redis connection ready");
    });

    redisConnection.on("error", (err) => {
        console.error("[Queue] Redis connection error:", err.message);
    });

    redisConnection.on("close", () => {
        console.log("[Queue] Redis connection closed");
    });

    redisConnection.on("reconnecting", () => {
        console.log("[Queue] Redis reconnecting...");
    });

    return redisConnection;
};

/**
 * Close Redis connection gracefully
 */
export const closeRedisConnection = async (): Promise<void> => {
    if (!redisConnection) {
        console.log("[Queue] No Redis connection to close");
        return;
    }

    isShuttingDown = true;

    try {
        console.log("[Queue] Closing Redis connection...");
        await redisConnection.quit();
        redisConnection = null;
        console.log("[Queue] Redis connection closed successfully");
    } catch (error) {
        console.error("[Queue] Error closing Redis connection:", error);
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
        console.error("[Queue] Redis health check failed:", error);
        return false;
    }
};
