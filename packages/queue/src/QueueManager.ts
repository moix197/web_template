import { Queue, Worker } from "bullmq";
import { getRedisConnection, closeRedisConnection } from "./connection";
import { getQueueConfig, DEFAULT_JOB_OPTIONS } from "./config";
import { getQueueDriver, type QueueDriver } from "./driver";
import {
    InlineQueueDriver,
    type InlineDeferFn,
    type RecurringJobRunResult,
    type RecurringRunClaimFn,
} from "./inlineDriver";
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
    private inline = new InlineQueueDriver();

    /** Active driver, read from QUEUE_DRIVER (bullmq | inline). */
    getDriver(): QueueDriver {
        return getQueueDriver();
    }

    private isInline(): boolean {
        return this.getDriver() === "inline";
    }

    /**
     * Initialize all queues and workers
     */
    async initialize(customConfig?: Partial<QueueConfig>): Promise<void> {
        if (this.initialized) {
            console.log("[Queue] Already initialized");
            return;
        }

        if (this.isInline()) {
            this.initialized = true;
            console.log("[Queue] Inline driver active (no Redis, jobs run in-process)");
            return;
        }

        try {
            // Merge custom config with defaults
            this.config = {
                ...getQueueConfig(),
                ...customConfig,
            };

            console.log("[Queue] Initializing queue system...");

            // Verify Redis connection is available
            getRedisConnection(this.config.redis);

            this.initialized = true;
            console.log("[Queue] Queue system initialized successfully");
        } catch (error) {
            console.error("[Queue] Failed to initialize:", error);
            throw error;
        }
    }

    /**
     * Register a queue (without a worker).
     * Idempotent — if the queue already exists, returns early.
     * Use this for packages that only enqueue jobs but don't process them.
     */
    registerQueue(queueName: string): void {
        if (this.isInline() || this.queues[queueName]) return;

        if (!this.config) {
            throw new Error("Queue system not initialized");
        }

        const connection = getRedisConnection(this.config.redis);
        this.queues[queueName] = new Queue(queueName, {
            connection,
            defaultJobOptions: this.config.defaultJobOptions,
        });

        if (process.env.NODE_ENV !== "production") {
            console.log(`[Queue] Registered queue: "${queueName}"`);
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
        if (this.isInline()) {
            this.inline.registerProcessor(queueName, processor);
            return;
        }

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
            console.log(`[Queue] Job ${job.id} in ${queueName} completed`);
        });

        this.workers[queueName].on("failed", (job, err) => {
            console.error(
                `[Queue] Job ${job?.id} in ${queueName} failed:`,
                err.message,
                `\n  Job data: ${JSON.stringify(job?.data ?? {})}\n  Stack: ${err.stack ?? "no stack"}`,
            );
        });

        this.workers[queueName].on("error", (err) => {
            console.error(`[Queue] Worker error in ${queueName}:`, err);
        });

        console.log(`[Queue] Registered worker for: ${queueName}`);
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
        if (this.isInline()) {
            await this.inline.addJob(queueName, jobName, data, options);
            return;
        }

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
            console.log(`[Queue] Added job ${jobName} to ${queueName}`);
        } catch (error) {
            console.error(`[Queue] Failed to add job to ${queueName}:`, error);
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
        if (this.isInline()) {
            this.inline.addRecurringJob({ queueName, jobName, data, cronPattern });
            console.log(`[Queue:inline] Stored recurring job ${jobName} in ${queueName} (${cronPattern})`);
            return;
        }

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
            console.log(
                `[Queue] Added recurring job ${jobName} to ${queueName} (${cronPattern})`
            );
        } catch (error) {
            console.error(
                `[Queue] Failed to add recurring job to ${queueName}:`,
                error
            );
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
        if (this.isInline()) {
            return this.inline.removeRecurringJobs(queueName);
        }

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

            console.log(
                `[Queue] Removed ${repeatableJobs.length} old repeating jobs from ${queueName}`
            );
            return repeatableJobs.length;
        } catch (error) {
            console.error(
                `[Queue] Failed to remove repeating jobs from ${queueName}:`,
                error
            );
            throw error;
        }
    }

    /**
     * Inline driver only: run recurring jobs whose cron fired in
     * (now - windowMinutes, now]. Call from a scheduled HTTP route.
     */
    async runDueRecurringJobs(
        now: Date = new Date(),
        windowMinutes: number = 5
    ): Promise<RecurringJobRunResult[]> {
        if (!this.isInline()) {
            throw new Error("runDueRecurringJobs is only available with QUEUE_DRIVER=inline");
        }
        return this.inline.runDueRecurringJobs(now, windowMinutes);
    }

    /**
     * Inline driver only: defer job execution (e.g. next/server `after()`)
     * so the caller's response isn't blocked. Pass null to run jobs awaited.
     */
    setInlineDefer(deferFn: InlineDeferFn | null): void {
        this.inline.setDefer(deferFn);
    }

    /**
     * Inline driver only: atomic per-occurrence claim (e.g. a Mongo last-run
     * record) so overlapping ticks and instances run each occurrence once.
     */
    setRecurringRunClaim(claimFn: RecurringRunClaimFn | null): void {
        this.inline.setRecurringRunClaim(claimFn);
    }

    /** Inline driver only: recurring job definitions currently stored. */
    getInlineRecurringJobs() {
        return this.inline.getRecurringJobs();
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
        if (this.isInline()) {
            return this.inline.getProcessorNames().map((name) => ({
                name,
                running: true,
                processing: 0,
                concurrency: 1,
            }));
        }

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
        if (this.isInline()) {
            this.inline.reset();
            this.initialized = false;
            return;
        }

        if (!this.initialized) {
            console.log("[Queue] Not initialized, nothing to shutdown");
            return;
        }

        console.log("[Queue] Shutting down queue system...");

        try {
            // Close all workers first (wait for active jobs to complete)
            const workerPromises = Object.values(this.workers).map((worker) =>
                worker.close()
            );
            await Promise.all(workerPromises);
            console.log("[Queue] All workers closed");

            // Close all queues
            const queuePromises = Object.values(this.queues).map((queue) =>
                queue.close()
            );
            await Promise.all(queuePromises);
            console.log("[Queue] All queues closed");

            // Close Redis connection
            await closeRedisConnection();

            // Reset state
            this.queues = {};
            this.workers = {};
            this.config = null;
            this.initialized = false;

            console.log("[Queue] Queue system shutdown complete");
        } catch (error) {
            console.error("[Queue] Error during shutdown:", error);
            throw error;
        }
    }

    /**
     * Check if queue system is initialized
     */
    isInitialized(): boolean {
        // Inline driver has no connections to set up, so it is always usable
        return this.initialized || this.isInline();
    }
}

// Export singleton instance — stored on global so Next.js API routes and
// instrumentation share the same instance across webpack bundle contexts.
const globalForQueue = global as typeof globalThis & { __queueManager?: QueueManagerClass };
if (!globalForQueue.__queueManager) {
    globalForQueue.__queueManager = new QueueManagerClass();
}
export const QueueManager = globalForQueue.__queueManager;
