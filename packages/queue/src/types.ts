import type { JobsOptions, Queue, Worker } from "bullmq";
import type { RedisOptions } from "ioredis";

// ============================================================================
// Queue Configuration Types
// ============================================================================

export interface QueueConfig {
    redis: RedisOptions;
    workers?: Record<string, WorkerConfig>;
    defaultJobOptions?: JobsOptions;
}

export interface WorkerConfig {
    concurrency?: number;
    limiter?: {
        max: number;
        duration: number;
    };
}

// ============================================================================
// Job Data Types
// ============================================================================

export interface BaseJobData {
    tenantId: string;
    createdBy?: string;
    metadata?: Record<string, unknown>;
    requestId?: string;
}

// Generic Job Data (for config-driven jobs)
export interface GenericJobData extends BaseJobData {
    category: string;
    itemId?: string;
    data: Record<string, unknown>;
}

// Scheduled Job Types (for global recurring jobs)
export interface ScheduledJobData extends BaseJobData {
    jobType: string;
    jobName: string; // Unique identifier for the job
    data?: Record<string, unknown>; // Optional job-specific data
}

// ============================================================================
// Job / Processor Types
// ============================================================================

/**
 * The slice of a BullMQ `Job` (and of the inline driver's job) that
 * processors may rely on. `data` is `unknown` by default: it comes from
 * Redis / the caller, so processors that expect a shape annotate their
 * parameter (e.g. `QueueJob<MyJobData>`).
 */
export interface QueueJob<TData = unknown> {
    id?: string;
    name: string;
    data: TData;
    moveToDelayed(timestamp: number, token?: string): Promise<void>;
}

/**
 * A queue processor. Declared with method syntax so a processor annotated
 * with a concrete data shape (`QueueJob<MyJobData>`) is assignable to the
 * default `JobProcessor` held by the queue and the inline driver.
 */
export type JobProcessor<TData = unknown> = {
    bivarianceHack(job: QueueJob<TData>, token?: string): Promise<unknown>;
}["bivarianceHack"];

// ============================================================================
// Job Result Types
// ============================================================================

export interface JobResult {
    success: boolean;
    message?: string;
    data?: unknown;
    error?: string;
}

// ============================================================================
// Queue Metrics Types
// ============================================================================

export interface QueueMetrics {
    waiting: number;
    active: number;
    completed: number;
    failed: number;
    delayed: number;
    paused: number;
}

export interface AllQueueMetrics {
    [queueName: string]: QueueMetrics;
}

export interface WorkerStatus {
    name: string;
    running: boolean;
    processing: number;
    concurrency: number;
}

// ============================================================================
// Job Inspection Types (for admin dashboards / observability)
// ============================================================================

/**
 * Sanitized representation of a Bull job suitable for transport to admin
 * dashboards. Job `data` and `returnvalue` are passed through `sanitizeObject`
 * by the route layer before they reach this shape — never include raw values.
 */
export interface SanitizedJobSummary {
    /** Bull job id */
    id: string;
    /** Queue this job belongs to */
    queueName: string;
    /** Bull job name (the second arg to `addJob`) */
    name: string;
    /** Lifecycle state: waiting / active / completed / failed / delayed / paused */
    state: string;
    /** Sanitized job data (PII fields stripped) */
    data: unknown;
    /** Sanitized return value (PII fields stripped, if any) */
    returnValue: unknown;
    /** Truncated failure reason if the job failed */
    failedReason?: string;
    /** Number of attempts already made */
    attemptsMade: number;
    /** Epoch ms when the job was created */
    timestamp: number;
    /** Epoch ms when processing started, if started */
    processedOn?: number;
    /** Epoch ms when the job finished, if finished */
    finishedOn?: number;
}

// ============================================================================
// Tenant Fairness Types
// ============================================================================

export interface TenantFairnessConfig {
    /** Max concurrent jobs per tenant (default: 1) */
    maxConcurrentPerTenant: number;
    /** Milliseconds to delay a throttled job before retry (default: 30000) */
    delayWhenThrottled: number;
    /** Redis key TTL seconds — auto-releases slot on worker crash (default: 600) */
    ttlSeconds: number;
}

// ============================================================================
// Queue Manager Types
// ============================================================================

export interface QueueRegistry {
    [queueName: string]: Queue;
}

export interface WorkerRegistry {
    [workerName: string]: Worker;
}

// ============================================================================
// Job Options Types
// ============================================================================

export interface AddJobOptions extends JobsOptions {
    priority?: number;
    delay?: number;
    attempts?: number;
    backoff?: {
        type: "exponential" | "fixed";
        delay: number;
    };
}

// ============================================================================
// Config Hook Types (for lifecycle integration)
// ============================================================================

export interface ScheduleJobHook {
    type: "scheduleJob";
    queueName: string;
    jobName: string;
    jobId?: string; // Supports string interpolation e.g. "ai_classify_{_id}" for queue-level dedup
    delay?: number;
    priority?: number;
    data: Record<string, unknown>;
    condition?: {
        path: string;
        equals?: unknown;
        notEquals?: unknown;
    };
}
