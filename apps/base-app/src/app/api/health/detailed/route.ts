import { NextResponse } from "next/server";
import Redis from "ioredis";
import { connectToDatabase } from "@moix197/db/server";
import { getRedisOptionsFromEnv, isInlineQueueDriver } from "@moix197/queue/server";

/**
 * Detailed health check endpoint
 * Verifies MongoDB and Redis connectivity (Redis is skipped with QUEUE_DRIVER=inline)
 * Returns 200 OK if all dependencies are healthy, 503 if any are unhealthy
 */
export async function GET() {
    const checks: Record<string, any> = {
        timestamp: new Date().toISOString(),
        service: "base-app",
        status: "healthy",
    };

    let overallHealthy = true;

    // Check MongoDB connection
    try {
        const connection = await connectToDatabase();
        const readyState = connection.readyState;

        checks.mongodb = {
            status: readyState === 1 ? "healthy" : "unhealthy",
            readyState,
            readyStateLabel:
                readyState === 0
                    ? "disconnected"
                    : readyState === 1
                    ? "connected"
                    : readyState === 2
                    ? "connecting"
                    : readyState === 3
                    ? "disconnecting"
                    : "unknown",
        };

        if (readyState !== 1) {
            overallHealthy = false;
        }
    } catch (error: any) {
        checks.mongodb = {
            status: "unhealthy",
            error: error.message,
        };
        overallHealthy = false;
    }

    // Check Redis connection (not used by the inline queue driver)
    if (isInlineQueueDriver()) {
        checks.redis = { status: "skipped", driver: "inline" };
    } else {
        try {
            // Redis connection for health check (same env config as the queue: REDIS_URL or REDIS_HOST/PORT)
            const redisClient = new Redis({
                ...getRedisOptionsFromEnv(),
                maxRetriesPerRequest: 1,
                retryStrategy: () => null, // Don't retry, fail fast
                lazyConnect: true,
            });

            await redisClient.connect();
            const pingResult = await redisClient.ping();

            checks.redis = {
                status: pingResult === "PONG" ? "healthy" : "unhealthy",
                ping: pingResult,
            };

            if (pingResult !== "PONG") {
                overallHealthy = false;
            }

            await redisClient.quit();
        } catch (error: any) {
            checks.redis = {
                status: "unhealthy",
                error: error.message,
            };
            overallHealthy = false;
        }
    }

    checks.realtime = {
        driver: process.env.NEXT_PUBLIC_REALTIME_DRIVER || "socketio",
    };

    // Overall status
    checks.status = overallHealthy ? "healthy" : "degraded";

    return NextResponse.json(checks, {
        status: overallHealthy ? 200 : 503,
    });
}
