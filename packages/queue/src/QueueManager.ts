import { Queue, Worker } from "bullmq";
import { logger } from "@moix197/observability/server";
import { getRedisConnection, closeRedisConnection } from "./connection";
import { getQueueConfig, DEFAULT_JOB_OPTIONS } from "./config";
import type {
    QueueConfig,
    QueueRegistry,
    WorkerRegistry,
    AddJobOptions,
    QueueMetrics,
    AllQueueMetrics,
    WorkerStatus,
} from "./types";

// ============================================================================
// Queue Manager Class
// ============================================================================

class QueueManagerClass {
    private queues: QueueRegistry = {};
    private workers: WorkerRegistry = {};
    private config: QueueConfig | null = null;
    private initialized = false;

    /**
     * Initialize all queues and workers
     */
    async initialize(customConfig?: Partial<QueueConfig>): Promise<void> {
        if (this.initialized) {
            logger.info("[Queue] Already initialized");
            return;
        }

        try {
            // Merge custom config with defaults
            this.config = {
                ...getQueueConfig(),
                ...customConfig,
            };

            logger.info("[Queue] Initializing queue system...");

            // Verify Redis connection is available
            getRedisConnection(this.config.redis);

            this.initialized = true;
            logger.info("[Queue] Queue system initialized successfully");
        } catch (error) {
            logger.error("[Queue] Failed to initialize:", { error: String(error) });
            throw error;
        }
    }

    /**
     * Register a queue (without a worker).
     * Idempotent — if the queue already exists, returns early.
     * Use this for packages that only enqueue jobs but don't process them.
     */
    registerQueue(queueName: string): void {
        if (this.queues[queueName]) return;

        if (!this.config) {
            throw new Error("Queue system not initialized");
        }

        const connection = getRedisConnection(this.config.redis);
        this.queues[queueName] = new Queue(queueName, {
            connection,
            defaultJobOptions: this.config.defaultJobOptions,
        });

        if (process.env.NODE_ENV !== "production") {
            logger.debug(`[Queue] Registered queue: "${queueName}"`);
        }
    }

    /**
     * Register a worker for a specific queue
     */
    registerWorker(
        queueName: string,
        processor: (job: any, token?: string) => Promise<any>,
        concurrency?: number
    ): void {
        if (!this.config) {
            throw new Error("Queue system not initialized");
        }

        const connection = getRedisConnection(this.config.redis);

        this.workers[queueName] = new Worker(queueName, processor, {
            connection,
            concurrency: concurrency || 5,
        });

        // Worker event handlers
        this.workers[queueName].on("completed", (job) => {
            const requestId = (job.data as any)?.requestId;
            logger.info(`[Queue] Job ${job.id} in ${queueName} completed`, {
                jobId: job.id,
                queueName,
                ...(requestId !== undefined ? { requestId } : {}),
            });
        });

        this.workers[queueName].on("failed", (job, err) => {
            const requestId = (job?.data as any)?.requestId;
            logger.error(`[Queue] Job ${job?.id} in ${queueName} failed`, {
                jobId: job?.id,
                queueName,
                errorMessage: err.message,
                stack: err.stack ?? "no stack",
                ...(requestId !== undefined ? { requestId } : {}),
            });
        });

        this.workers[queueName].on("error", (err) => {
            logger.error(`[Queue] Worker error in ${queueName}`, {
                queueName,
                error: String(err),
            });
        });

        logger.info(`[Queue] Registered worker for: ${queueName}`, { queueName });
    }

    /**
     * Add a job to a queue
     */
    async addJob(
        queueName: string,
        jobName: string,
        data: object,
        options?: AddJobOptions
    ): Promise<void> {
        if (!this.initialized) {
            throw new Error("Queue system not initialized");
        }

        this.registerQueue(queueName);
        const queue = this.queues[queueName];

        try {
            const jobOptions = {
                ...DEFAULT_JOB_OPTIONS,
                ...options,
            };

            await queue.add(jobName, data, jobOptions);
            logger.info(`[Queue] Added job ${jobName} to ${queueName}`, { jobName, queueName });
        } catch (error) {
            logger.error(`[Queue] Failed to add job to ${queueName}`, { jobName, queueName, error: String(error) });
            throw error;
        }
    }

    /**
     * Add a recurring job (cron-based)
     */
    async addRecurringJob(
        queueName: string,
        jobName: string,
        data: object,
        cronPattern: string
    ): Promise<void> {
        if (!this.initialized) {
            throw new Error("Queue system not initialized");
        }

        this.registerQueue(queueName);
        const queue = this.queues[queueName];

        try {
            await queue.add(jobName, data, {
                repeat: {
                    pattern: cronPattern,
                },
                jobId: `recurring-${jobName}`, // Prevents duplicates
                removeOnComplete: true, // Clean up completed jobs
                removeOnFail: { count: 5 }, // Keep last 5 failures for debugging
            });
            logger.info(`[Queue] Added recurring job ${jobName} to ${queueName}`, { jobName, queueName, cronPattern });
        } catch (error) {
            logger.error(`[Queue] Failed to add recurring job to ${queueName}`, { jobName, queueName, error: String(error) });
            throw error;
        }
    }

    /**
     * Remove all repeating jobs from a queue
     * Used on server startup to ensure clean slate before re-registering
     *
     * @param queueName - Name of the queue to clean
     * @returns Number of jobs removed
     */
    async removeAllRepeatingJobs(queueName: string): Promise<number> {
        if (!this.initialized) {
            throw new Error("Queue system not initialized");
        }

        this.registerQueue(queueName);
        const queue = this.queues[queueName];

        try {
            const repeatableJobs = await queue.getRepeatableJobs();

            for (const job of repeatableJobs) {
                await queue.removeRepeatableByKey(job.key);
            }

            logger.info(`[Queue] Removed ${repeatableJobs.length} old repeating jobs from ${queueName}`, { queueName, count: repeatableJobs.length });
            return repeatableJobs.length;
        } catch (error) {
            logger.error(`[Queue] Failed to remove repeating jobs from ${queueName}`, { queueName, error: String(error) });
            throw error;
        }
    }

    /**
     * Get queue instance by name
     */
    getQueue(queueName: string): Queue | undefined {
        return this.queues[queueName];
    }

    /**
     * Get worker instance by name
     */
    getWorker(queueName: string): Worker | undefined {
        return this.workers[queueName];
    }

    /**
     * Get metrics for a specific queue
     */
    async getQueueMetrics(queueName: string): Promise<QueueMetrics> {
        const queue = this.queues[queueName];
        if (!queue) {
            throw new Error(`Queue not found: ${queueName}`);
        }

        const counts = await queue.getJobCounts();

        return {
            waiting: counts.waiting || 0,
            active: counts.active || 0,
            completed: counts.completed || 0,
            failed: counts.failed || 0,
            delayed: counts.delayed || 0,
            paused: counts.paused || 0,
        };
    }

    /**
     * Get metrics for all queues
     */
    async getAllQueueMetrics(): Promise<AllQueueMetrics> {
        const metrics: AllQueueMetrics = {};

        for (const queueName of Object.keys(this.queues)) {
            metrics[queueName] = await this.getQueueMetrics(queueName);
        }

        return metrics;
    }

    /**
     * Get worker status
     */
    getWorkerStatus(): WorkerStatus[] {
        return Object.entries(this.workers).map(([name, worker]) => ({
            name,
            running: worker.isRunning(),
            processing: 0, // BullMQ Worker doesn't expose activeJobs count synchronously
            concurrency: worker.opts.concurrency || 1,
        }));
    }

    /**
     * Gracefully shutdown all queues and workers
     */
    async shutdown(): Promise<void> {
        if (!this.initialized) {
            logger.info("[Queue] Not initialized, nothing to shutdown");
            return;
        }

        logger.info("[Queue] Shutting down queue system...");

        try {
            // Close all workers first (wait for active jobs to complete)
            const workerPromises = Object.values(this.workers).map((worker) =>
                worker.close()
            );
            await Promise.all(workerPromises);
            logger.info("[Queue] All workers closed");

            // Close all queues
            const queuePromises = Object.values(this.queues).map((queue) =>
                queue.close()
            );
            await Promise.all(queuePromises);
            logger.info("[Queue] All queues closed");

            // Close Redis connection
            await closeRedisConnection();

            // Reset state
            this.queues = {};
            this.workers = {};
            this.config = null;
            this.initialized = false;

            logger.info("[Queue] Queue system shutdown complete");
        } catch (error) {
            logger.error("[Queue] Error during shutdown", { error: String(error) });
            throw error;
        }
    }

    /**
     * Check if queue system is initialized
     */
    isInitialized(): boolean {
        return this.initialized;
    }
}

// Export singleton instance — stored on global so Next.js API routes and
// instrumentation share the same instance across webpack bundle contexts.
const globalForQueue = global as typeof globalThis & { __queueManager?: QueueManagerClass };
if (!globalForQueue.__queueManager) {
    globalForQueue.__queueManager = new QueueManagerClass();
}
export const QueueManager = globalForQueue.__queueManager;
