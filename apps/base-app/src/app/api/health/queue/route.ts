// Queue Health Check Endpoint
// GET /api/health/queue
// Auth: `Authorization: Bearer ${HEALTH_SECRET}` (401 otherwise)
//
// Returns queue and worker health status for monitoring/alerting
//
// Response (healthy):
// {
//   "healthy": true,
//   "workers": [
//     { "name": "subscriptions", "running": true, "processing": 2, "concurrency": 5 },
//     { "name": "emails", "running": true, "processing": 5, "concurrency": 10 }
//   ],
//   "metrics": {
//     "subscriptions": { "waiting": 0, "active": 2, "completed": 145, "failed": 0 },
//     "emails": { "waiting": 3, "active": 5, "completed": 1024, "failed": 2 }
//   }
// }
//
// Response (unhealthy): HTTP 503
// {
//   "healthy": false,
//   "error": "Worker 'emails' is not running",
//   "workers": [...],
//   "metrics": {...}
// }

import { QueueManager } from "@moix197/queue/server";
import { NextResponse } from "next/server";
import { rejectUnauthorizedHealthRequest } from "@/lib/healthAuth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
    const unauthorized = rejectUnauthorizedHealthRequest(req);
    if (unauthorized) return unauthorized;

    try {
        // Inline driver: no Redis queues/workers, report registered processors and recurring jobs
        if (QueueManager.getDriver() === "inline") {
            return NextResponse.json(
                {
                    healthy: true,
                    driver: "inline",
                    redis: "skipped",
                    processors: QueueManager.getWorkerStatus().map((w) => w.name),
                    recurringJobs: QueueManager.getInlineRecurringJobs().map(
                        ({ queueName, jobName, cronPattern }) => ({ queueName, jobName, cronPattern })
                    ),
                    timestamp: new Date().toISOString(),
                },
                { status: 200 }
            );
        }

        // Check if queue system is initialized
        if (!QueueManager.isInitialized()) {
            return NextResponse.json(
                {
                    healthy: false,
                    error: "Queue system not initialized",
                    hint: "Set ENABLE_QUEUE_WORKERS=true in environment variables",
                },
                { status: 503 }
            );
        }

        // Get worker status
        const workers = QueueManager.getWorkerStatus();

        // Check if all workers are running
        const allWorkersRunning = workers.every((w) => w.running);

        // Get queue metrics
        const metrics = await QueueManager.getAllQueueMetrics();

        // Check for excessive failures (more than 10% failure rate)
        const hasExcessiveFailures = Object.values(metrics).some((queueMetrics) => {
            const total = queueMetrics.completed + queueMetrics.failed;
            if (total === 0) return false;
            const failureRate = queueMetrics.failed / total;
            return failureRate > 0.1; // More than 10% failures
        });

        // Determine overall health
        const healthy = allWorkersRunning && !hasExcessiveFailures;

        // Error message if unhealthy
        let error: string | undefined;
        if (!allWorkersRunning) {
            const stoppedWorkers = workers
                .filter((w) => !w.running)
                .map((w) => w.name)
                .join(", ");
            error = `Workers not running: ${stoppedWorkers}`;
        } else if (hasExcessiveFailures) {
            error = "Excessive job failures detected (>10% failure rate)";
        }

        const response = {
            healthy,
            ...(error && { error }),
            workers,
            metrics,
            timestamp: new Date().toISOString(),
        };

        // Return 200 if healthy, 503 if unhealthy
        return NextResponse.json(response, {
            status: healthy ? 200 : 503,
        });
    } catch (error) {
        console.error("[HealthCheck] Error checking queue health:", error);
        return NextResponse.json(
            {
                healthy: false,
                error: "Failed to check queue health",
            },
            { status: 503 }
        );
    }
}
