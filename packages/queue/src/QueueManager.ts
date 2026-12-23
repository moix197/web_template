import { Queue, Worker } from "bullmq";
import { logger } from "@moix197/observability/server";
import { sanitizeJobData } from "./jobDataRedaction";
import { idToString, isObjectIdString } from "@moix197/helpers";
import { getRedisConnection, closeRedisConnection } from "./connection";
import { getQueueConfig, DEFAULT_JOB_OPTIONS } from "./config";
import { isValidQueueName } from "./queueNames";
import { writeJobHistory } from "./writeJobHistory";
import type {
    JobHistoryConfigs,
    JobHistoryModels,
    WriteJobHistoryDeps,
} from "./writeJobHistory";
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
    SanitizedJobSummary,
    JobProcessor,
} from "./types";

// Max characters retained for `failedReason` — keeps API responses bounded
// regardless of upstream stack-trace verbosity.
const FAILED_REASON_MAX_LEN = 500;
// Max jobs returned per state by `getJobsByQueue` — prevents accidental
// dashboard fetches from pulling thousands of records.
const JOB_LIST_LIMIT = 50;
// Delayed jobs read per page by the one-time legacy repeatable sweep.
const LEGACY_DELAYED_PAGE_SIZE = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/**
 * Reads an id-like field from untyped job data. Strings pass through; an
 * ObjectId (or populated doc) is converted and kept only if it yields a valid
 * ObjectId string. Anything else is `undefined`.
 */
export function readJobField(data: unknown, field: string): string | undefined {
    const value = isRecord(data) ? data[field] : undefined;
    if (typeof value === "string") return value;
    const asString = idToString(value);
    return isObjectIdString(asString) ? asString : undefined;
}

function asRecord(data: unknown): Record<string, unknown> | undefined {
    return isRecord(data) ? data : undefined;
}

// ============================================================================
// Queue Manager Class
// ============================================================================

/** Options for initialize() — models/configs/deps enable job history writes. */
export interface QueueInitOptions {
    customConfig?: Partial<QueueConfig>;
    models?: JobHistoryModels;
    configs?: JobHistoryConfigs;
    jobHistoryDeps?: Pick<WriteJobHistoryDeps, "getDataFromDb" | "addItemToDb" | "circuitBreaker" | "validateValues">;
}

class QueueManagerClass {
    private queues: QueueRegistry = {};
    private workers: WorkerRegistry = {};
    private config: QueueConfig | null = null;
    private initialized = false;
    private _jobHistoryDeps: WriteJobHistoryDeps | null = null;
    private inline = new InlineQueueDriver();
    /** Queues whose legacy repeatables were already swept in this process. */
    private legacySweptQueues = new Set<string>();

    /** Active driver, read from QUEUE_DRIVER (bullmq | inline). */
    getDriver(): QueueDriver {
        return getQueueDriver();
    }

    private isInline(): boolean {
        return this.getDriver() === "inline";
    }

    /**
     * Initialize all queues and workers.
     *
     * Accepts an optional `QueueInitOptions` object to supply models, configs,
     * and DB deps for job history writes. Also accepts the legacy
     * `Partial<QueueConfig>` signature for backwards compatibility.
     */
    async initialize(optsOrConfig?: Partial<QueueConfig> | QueueInitOptions): Promise<void> {
        if (this.initialized) {
            logger.info("[Queue] Already initialized");
            return;
        }

        // Disambiguate legacy Partial<QueueConfig> from new QueueInitOptions
        const isInitOpts = optsOrConfig && ("models" in optsOrConfig || "configs" in optsOrConfig || "jobHistoryDeps" in optsOrConfig);
        const customConfig = isInitOpts
            ? (optsOrConfig as QueueInitOptions).customConfig
            : (optsOrConfig as Partial<QueueConfig> | undefined);
        const opts = isInitOpts ? (optsOrConfig as QueueInitOptions) : undefined;

        // Store job history deps if provided
        if (opts?.models && opts?.configs && opts?.jobHistoryDeps) {
            this._jobHistoryDeps = {
                models: opts.models,
                configs: opts.configs,
                ...opts.jobHistoryDeps,
            };
        }

        if (this.isInline()) {
            this.initialized = true;
            logger.info("[Queue] Inline driver active (no Redis, jobs run in-process)");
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
            logger.debug(`[Queue] Registered queue: "${queueName}"`);
        }
    }

    /** The queue instance (BullMQ driver only), registered on first use. */
    private getOrRegisterQueue(queueName: string): Queue {
        this.registerQueue(queueName);
        const queue = this.queues[queueName];
        if (!queue) throw new Error(`Queue not registered locally: ${queueName}`);
        return queue;
    }

    /**
     * Register a worker for a specific queue
     */
    registerWorker(
        queueName: string,
        processor: JobProcessor,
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
            const requestId = readJobField(job.data, "requestId");
            const durationMs = job.finishedOn && job.processedOn
                ? job.finishedOn - job.processedOn
                : undefined;
            logger.info(`[Queue] Job ${job.id} in ${queueName} completed`, {
                jobId: job.id,
                queueName,
                ...(requestId !== undefined ? { requestId } : {}),
            });

            // Fire-and-forget: write job history record
            if (this._jobHistoryDeps) {
                void writeJobHistory(
                    {
                        jobId: String(job.id ?? ""),
                        queueName,
                        status: "completed",
                        tenantId: readJobField(job.data, "tenantId"),
                        requestId,
                        durationMs,
                        jobData: asRecord(job.data),
                        returnValue: job.returnvalue,
                    },
                    this._jobHistoryDeps,
                );
            }
        });

        this.workers[queueName].on("failed", (job, err) => {
            const requestId = readJobField(job?.data, "requestId");
            const durationMs = job?.finishedOn && job?.processedOn
                ? job.finishedOn - job.processedOn
                : undefined;
            logger.error(`[Queue] Job ${job?.id} in ${queueName} failed`, {
                jobId: job?.id,
                queueName,
                errorMessage: err.message,
                stack: err.stack ?? "no stack",
                ...(requestId !== undefined ? { requestId } : {}),
            });

            // Fire-and-forget: write job history record
            if (this._jobHistoryDeps && job) {
                void writeJobHistory(
                    {
                        jobId: String(job.id ?? ""),
                        queueName,
                        status: "failed",
                        tenantId: readJobField(job.data, "tenantId"),
                        requestId,
                        durationMs,
                        error: err.message,
                        jobData: asRecord(job.data),
                    },
                    this._jobHistoryDeps,
                );
            }
        });

        // Note: BullMQ does not emit a native "throttled" event. The
        // `throttled` JobStatus is reserved for tenant-fairness throttling
        // (see `tenantFairness.ts`). When a processor wraps job execution
        // with `acquireTenantSlot` and gets `false`, it should call
        // `writeJobHistory` with status "throttled" directly before
        // delaying the job. That integration will be wired when
        // tenant-fairness is composed into `registerWorker`.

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
        if (this.isInline()) {
            await this.inline.addJob(queueName, jobName, data, options);
            return;
        }

        if (!this.initialized) {
            throw new Error("Queue system not initialized");
        }

        const queue = this.getOrRegisterQueue(queueName);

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
     * Add a recurring job (cron-based, evaluated in UTC).
     * BullMQ: upserts a job scheduler keyed by `jobName`, so re-registering on
     * boot updates it instead of duplicating. Legacy repeatables in the queue
     * are swept once per process first, so old Redis keys don't double-fire.
     */
    async addRecurringJob(
        queueName: string,
        jobName: string,
        data: object,
        cronPattern: string
    ): Promise<void> {
        if (this.isInline()) {
            this.inline.addRecurringJob({ queueName, jobName, data, cronPattern });
            logger.info(`[Queue:inline] Stored recurring job ${jobName} in ${queueName}`, { jobName, queueName, cronPattern });
            return;
        }

        if (!this.initialized) {
            throw new Error("Queue system not initialized");
        }

        const queue = this.getOrRegisterQueue(queueName);

        try {
            await this.sweepLegacyRepeatablesOnce(queueName, queue);
            await queue.upsertJobScheduler(
                jobName,
                { pattern: cronPattern, tz: "UTC" },
                {
                    name: jobName,
                    data,
                    opts: {
                        removeOnComplete: true, // Clean up completed jobs
                        removeOnFail: { count: 5 }, // Keep last 5 failures for debugging
                    },
                }
            );
            logger.info(`[Queue] Upserted job scheduler ${jobName} in ${queueName}`, { jobName, queueName, cronPattern });
        } catch (error) {
            logger.error(`[Queue] Failed to add recurring job to ${queueName}`, { jobName, queueName, error: String(error) });
            throw error;
        }
    }

    /**
     * Remove all recurring jobs from a queue: legacy repeatables and job
     * schedulers. Used on server startup to ensure clean slate before re-registering
     *
     * @param queueName - Name of the queue to clean
     * @returns Number of recurring jobs removed
     */
    async removeAllRepeatingJobs(queueName: string): Promise<number> {
        if (this.isInline()) {
            return this.inline.removeRecurringJobs(queueName);
        }

        if (!this.initialized) {
            throw new Error("Queue system not initialized");
        }

        const queue = this.getOrRegisterQueue(queueName);

        try {
            const legacyCount = await this.sweepLegacyRepeatablesOnce(queueName, queue);
            const schedulers = await queue.getJobSchedulers();

            for (const scheduler of schedulers) {
                await queue.removeJobScheduler(scheduler.key);
            }

            const count = legacyCount + schedulers.length;
            logger.info(`[Queue] Removed ${count} old recurring jobs from ${queueName}`, { queueName, count, legacyCount });
            return count;
        } catch (error) {
            logger.error(`[Queue] Failed to remove repeating jobs from ${queueName}`, { queueName, error: String(error) });
            throw error;
        }
    }

    /**
     * Remove the queue's legacy `repeat:` jobs (from `queue.add` with `repeat`)
     * once per process and queue. A failed sweep is retried on the next call.
     * Returns how many were removed (0 when the queue was already swept).
     */
    private async sweepLegacyRepeatablesOnce(queueName: string, queue: Queue): Promise<number> {
        if (this.legacySweptQueues.has(queueName)) return 0;

        const count = await this.removeLegacyRepeatables(queue);
        this.legacySweptQueues.add(queueName);
        return count;
    }

    /**
     * Legacy repeatables (bullmq 5 `queue.add` with `repeat`) and job schedulers
     * share BullMQ's `repeat` set. bullmq 6 removed the repeatable API and its
     * `getJobSchedulers()` throws on old `name:jobId:...` keys, so read the raw
     * ids from the backend: an id without scheduler metadata is legacy.
     * `removeJobScheduler` drops its set entry, metadata and next delayed job.
     */
    private async removeLegacyRepeatables(queue: Queue): Promise<number> {
        const backend = queue.getBackend();
        const range = await backend.getJobSchedulersRange(0, -1, true);
        const ids = range.filter((_, index) => index % 2 === 0); // [id, score, id, score, ...]
        const legacyKeys = new Set<string>();

        for (const id of ids) {
            if (await backend.isJobScheduler(id)) continue;
            await queue.removeJobScheduler(id);
            legacyKeys.add(id);
        }
        if (legacyKeys.size > 0) await this.removeLegacyDelayedJobs(queue, legacyKeys);
        return legacyKeys.size;
    }

    /**
     * An old `name:jobId:...` key's next delayed job has a hashed id that
     * `removeJobScheduler` doesn't find; remove it by its `repeatJobKey` so it
     * doesn't run once more next to the new scheduler. Pages through the
     * delayed set and removes only after the scan, so indices stay stable.
     */
    private async removeLegacyDelayedJobs(queue: Queue, legacyKeys: Set<string>): Promise<void> {
        const matches: string[] = [];

        for (let start = 0; ; start += LEGACY_DELAYED_PAGE_SIZE) {
            const page = await queue.getDelayed(start, start + LEGACY_DELAYED_PAGE_SIZE - 1);
            for (const job of page) {
                if (job.id && job.repeatJobKey && legacyKeys.has(job.repeatJobKey)) matches.push(job.id);
            }
            if (page.length < LEGACY_DELAYED_PAGE_SIZE) break;
        }
        for (const id of matches) await queue.remove(id);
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
     * Get the list of queue names this manager has registered (locally created
     * BullMQ Queue instances). Note this is the in-process registration map,
     * not the full set of queues that could exist in Redis — admin tooling
     * should validate caller input against `VALID_QUEUE_NAMES` (see
     * `queueNames.ts`) instead of relying on this list.
     */
    async getQueueNames(): Promise<string[]> {
        return Object.keys(this.queues);
    }

    /**
     * Sum of active jobs across all locally registered queues. Used by the
     * queue dashboard to render a single live counter.
     */
    async getActiveJobCount(): Promise<number> {
        let total = 0;
        for (const queue of Object.values(this.queues)) {
            const counts = await queue.getJobCounts("active");
            total += counts.active || 0;
        }
        return total;
    }

    /**
     * Return a sanitized snapshot of recent jobs for a single queue.
     *
     * - Caller MUST pre-validate `queueName` against `VALID_QUEUE_NAMES`. This
     *   method also rejects unknown names defensively so an upstream
     *   validation bug never reaches Redis with attacker-controlled input.
     * - Returns up to `JOB_LIST_LIMIT` jobs per state across
     *   waiting/active/completed/failed/delayed.
     * - `data` and `returnvalue` are passed through `sanitizeJobData` to strip
     *   PII keys and job secrets (email, token, to, magicLink, approveUrl,
     *   html, ...) before leaving the server.
     * - `failedReason` is truncated to `FAILED_REASON_MAX_LEN` characters.
     */
    async getJobsByQueue(queueName: string): Promise<SanitizedJobSummary[]> {
        if (!isValidQueueName(queueName)) {
            throw new Error(`Unknown queue name: ${queueName}`);
        }

        const queue = this.queues[queueName];
        if (!queue) return [];

        const jobs = await queue.getJobs(
            ["waiting", "active", "completed", "failed", "delayed"],
            0,
            JOB_LIST_LIMIT - 1,
            false,
        );

        const summaries: SanitizedJobSummary[] = [];
        for (const job of jobs) {
            if (!job) continue;
            const state = await job.getState().catch(() => "unknown");
            summaries.push({
                id: String(job.id ?? ""),
                queueName,
                name: job.name,
                state,
                data: sanitizeJobData(job.data),
                returnValue: sanitizeJobData(job.returnvalue),
                failedReason: job.failedReason
                    ? String(job.failedReason).slice(0, FAILED_REASON_MAX_LEN)
                    : undefined,
                attemptsMade: job.attemptsMade ?? 0,
                timestamp: job.timestamp ?? 0,
                processedOn: job.processedOn ?? undefined,
                finishedOn: job.finishedOn ?? undefined,
            });
        }
        return summaries;
    }

    /**
     * Drain all waiting + delayed jobs from a queue. Destructive — caller
     * MUST authorize and confirm before invoking. Pre-validate `queueName`.
     */
    async drainQueue(queueName: string): Promise<void> {
        if (!isValidQueueName(queueName)) {
            throw new Error(`Unknown queue name: ${queueName}`);
        }
        const queue = this.queues[queueName];
        if (!queue) {
            throw new Error(`Queue not registered locally: ${queueName}`);
        }
        await queue.drain();
    }

    /**
     * Retry a single failed job by id. Pre-validate `queueName`.
     */
    async retryJob(queueName: string, jobId: string): Promise<void> {
        if (!isValidQueueName(queueName)) {
            throw new Error(`Unknown queue name: ${queueName}`);
        }
        if (!jobId) throw new Error("jobId is required");

        const queue = this.queues[queueName];
        if (!queue) {
            throw new Error(`Queue not registered locally: ${queueName}`);
        }
        const job = await queue.getJob(jobId);
        if (!job) throw new Error(`Job not found: ${jobId}`);
        await job.retry();
    }

    /**
     * Remove a single job by id. Pre-validate `queueName`.
     */
    async removeJob(queueName: string, jobId: string): Promise<void> {
        if (!isValidQueueName(queueName)) {
            throw new Error(`Unknown queue name: ${queueName}`);
        }
        if (!jobId) throw new Error("jobId is required");

        const queue = this.queues[queueName];
        if (!queue) {
            throw new Error(`Queue not registered locally: ${queueName}`);
        }
        const job = await queue.getJob(jobId);
        if (!job) throw new Error(`Job not found: ${jobId}`);
        await job.remove();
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
            this.legacySweptQueues.clear();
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
