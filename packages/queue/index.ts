// ============================================================================
// Queue Package - Main Exports
// ============================================================================

// Core queue manager
export { QueueManager } from "./src/QueueManager";

// Configuration
export { QUEUE_NAMES, CRON_PATTERNS, getQueueConfig } from "./src/config";

// Connection management
export {
    getRedisConnection,
    closeRedisConnection,
    getConnectionStatus,
    isRedisHealthy,
} from "./src/connection";

// Worker initialization (will be populated in Phase 2)
export { initializeWorkers } from "./src/workers";

// Type exports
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
} from "./src/types";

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
    data: import("./src/types").JobData,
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
    data: import("./src/types").JobData,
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
