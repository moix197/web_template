/**
 * Server-only exports from @moix197/queue
 *
 * This file contains exports that have backend dependencies (BullMQ, Redis)
 * and should ONLY be imported in server-side code (API routes, server components, etc.)
 *
 * DO NOT import from this file in client-side code!
 *
 * Includes:
 * - QueueManager: Core queue management (uses BullMQ)
 * - Connection management: Redis connection handling
 * - Worker initialization: BullMQ worker setup
 * - Queue operations: addJob, addRecurringJob, metrics, etc.
 */

// Core queue manager
export { QueueManager } from "./src/QueueManager";

// Configuration
export { CRON_PATTERNS, getQueueConfig, getRedisOptionsFromEnv } from "./src/config";

// Driver selection (QUEUE_DRIVER=bullmq|inline)
export { getQueueDriver, isInlineQueueDriver } from "./src/driver";
export type { QueueDriver } from "./src/driver";
export type {
    InlineDeferFn,
    RecurringJobRunResult,
    RecurringJobDefinition,
    RecurringRunClaimFn,
} from "./src/inlineDriver";

// Connection management
export {
    getRedisConnection,
    closeRedisConnection,
    getConnectionStatus,
    isRedisHealthy,
} from "./src/connection";

// Worker initialization
export { initializeWorkers } from "./src/workers";

// Tenant fairness (per-tenant slot management)
export {
    acquireTenantSlot,
    releaseTenantSlot,
    getTenantSlotKey,
    getTenantFairnessRedis,
} from "./src/tenantFairness";
export { TENANT_FAIRNESS_DEFAULTS } from "./src/config";

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Initialize the queue system
 * Call this on application startup
 */
export const initializeQueues = async (
    customConfig?: Partial<import("./src/types").QueueConfig>
): Promise<void> => {
    const { QueueManager } = await import("./src/QueueManager");
    await QueueManager.initialize(customConfig);
};

/**
 * Shutdown the queue system gracefully
 * Call this on application shutdown
 */
export const shutdownQueues = async (): Promise<void> => {
    const { QueueManager } = await import("./src/QueueManager");
    await QueueManager.shutdown();
};

/**
 * Add a job to a queue
 */
export const addJob = async (
    queueName: string,
    jobName: string,
    data: object,
    options?: import("./src/types").AddJobOptions
): Promise<void> => {
    const { QueueManager } = await import("./src/QueueManager");
    await QueueManager.addJob(queueName, jobName, data, options);
};

/**
 * Add a recurring job (cron-based)
 */
export const addRecurringJob = async (
    queueName: string,
    jobName: string,
    data: object,
    cronPattern: string
): Promise<void> => {
    const { QueueManager } = await import("./src/QueueManager");
    await QueueManager.addRecurringJob(queueName, jobName, data, cronPattern);
};

/**
 * Get metrics for all queues
 */
export const getQueueMetrics = async (): Promise<
    import("./src/types").AllQueueMetrics
> => {
    const { QueueManager } = await import("./src/QueueManager");
    return await QueueManager.getAllQueueMetrics();
};

/**
 * Get worker status
 */
export const getWorkerStatus = (): import("./src/types").WorkerStatus[] => {
    const { QueueManager } = require("./src/QueueManager");
    return QueueManager.getWorkerStatus();
};
