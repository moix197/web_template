import { NextResponse } from "next/server";
import Redis from "ioredis";
import { connectToDatabase } from "@moix197/db/server";

/**
 * Detailed health check endpoint
 * Verifies MongoDB and Redis connectivity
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

    // Check Redis connection
    try {
        // Redis connection for health check (matches docker-compose.yml config)
        const redisClient = new Redis({
            host: process.env.REDIS_HOST || "redis",
            port: parseInt(process.env.REDIS_PORT || "6379"),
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

    // Overall status
    checks.status = overallHealthy ? "healthy" : "degraded";

    return NextResponse.json(checks, {
        status: overallHealthy ? 200 : 503,
    });
}
