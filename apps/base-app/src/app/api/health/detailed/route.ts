import { NextResponse } from "next/server";
import Redis from "ioredis";
import {
    connectToDatabase,
    getMigrationsStatus,
    getSystemTenantId,
    type MigrationsStatus,
} from "@moix197/db/server";
import { getRedisOptionsFromEnv, isInlineQueueDriver } from "@moix197/queue/server";
import { ensurePaymentIndexes, getPaymentIndexStatus, type PaymentIndexStatus } from "@moix197/payments/server";
import { rejectUnauthorizedHealthRequest } from "@/lib/healthAuth";
import { basicModels } from "@/data/models/models";
import MigrationRun from "@/data/models/MigrationRun.model";
import { migrations } from "@/migrations";

/**
 * Detailed health check endpoint
 * Verifies MongoDB and Redis connectivity (Redis is skipped with QUEUE_DRIVER=inline)
 * and the database migrations (degraded while one is pending or failed)
 * and the payment unique indexes (degraded until built; payment writes are refused meanwhile)
 * Returns 200 OK if all dependencies are healthy, 503 if any are unhealthy
 * Auth: `Authorization: Bearer ${HEALTH_SECRET}` (401 otherwise; public liveness is /api/health)
 */
export const dynamic = "force-dynamic";

type HealthStatus = "healthy" | "unhealthy";

interface HealthChecks {
    timestamp: string;
    service: string;
    status: "healthy" | "degraded";
    mongodb?: { status: HealthStatus; readyState?: number; readyStateLabel?: string };
    redis?:
        | { status: HealthStatus; ping?: string }
        | { status: "skipped"; driver: "inline" };
    realtime?: { driver: string };
    migrations?: MigrationsStatus;
    paymentIndexes?: PaymentIndexStatus;
}

/** Tries the payment index build (memoised; no DB call inside a failure backoff) and reports this process's state. */
async function readPaymentIndexStatus(): Promise<PaymentIndexStatus> {
    await ensurePaymentIndexes(basicModels).catch(() => undefined);
    return getPaymentIndexStatus(basicModels);
}

/** Migration state for this database; pending when this instance has no system tenant resolved yet. */
async function readMigrationsStatus(): Promise<MigrationsStatus> {
    const tenantId = getSystemTenantId();
    if (!tenantId) {
        const [firstMigration] = migrations;
        return firstMigration ? { status: "pending", id: firstMigration.id } : { status: "ok" };
    }
    return getMigrationsStatus({ tenantId, migrations, runModel: MigrationRun });
}

export async function GET(req: Request) {
    const unauthorized = rejectUnauthorizedHealthRequest(req);
    if (unauthorized) return unauthorized;

    const checks: HealthChecks = {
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
    } catch (error) {
        console.error("[HealthCheck] MongoDB check failed:", error);
        checks.mongodb = { status: "unhealthy" };
        overallHealthy = false;
    }

    // Check migrations (a read would wait for a connection that is not there)
    if (checks.mongodb?.status === "healthy") {
        try {
            checks.migrations = await readMigrationsStatus();
            if (checks.migrations.status !== "ok") overallHealthy = false;
        } catch (error) {
            console.error("[HealthCheck] Migrations check failed:", error);
            overallHealthy = false;
        }
        checks.paymentIndexes = await readPaymentIndexStatus();
        if (checks.paymentIndexes.status !== "ready") overallHealthy = false;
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
        } catch (error) {
            console.error("[HealthCheck] Redis check failed:", error);
            checks.redis = { status: "unhealthy" };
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
