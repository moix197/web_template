/**
 * Client-safe exports from @moix197/queue
 *
 * This file contains only type exports that are safe to import in both client and server code.
 * Types are compile-time only and don't cause webpack bundling issues.
 *
 * For server-only functionality (QueueManager, workers, connection management, queue operations),
 * import from @moix197/queue/server instead.
 *
 * Example:
 * import type { QueueConfig, JobData } from "@moix197/queue"; // ✅ Safe in client code
 * import { QueueManager } from "@moix197/queue/server";        // ✅ Only in server code
 */

// Type exports (compile-time only, safe for client)
export type {
    QueueConfig,
    WorkerConfig,
    JobData,
    BaseJobData,
    SubscriptionJobData,
    EmailJobData,
    NotificationJobData,
    GenericJobData,
    JobResult,
    QueueMetrics,
    AllQueueMetrics,
    WorkerStatus,
    AddJobOptions,
    ScheduleJobHook,
    AiPipelineJobData,
} from "./src/types";

// NOTE: Server-only exports moved to server.ts:
// - QueueManager (uses BullMQ)
// - QUEUE_NAMES, CRON_PATTERNS, getQueueConfig
// - getRedisConnection, closeRedisConnection, etc.
// - initializeWorkers
// - initializeQueues, shutdownQueues
// - addJob, addRecurringJob
// - getQueueMetrics, getWorkerStatus
//
// Use: import { QueueManager } from "@moix197/queue/server";
