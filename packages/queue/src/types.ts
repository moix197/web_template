import type { JobsOptions, Queue, Worker } from "bullmq";
import type { RedisOptions } from "ioredis";

// ============================================================================
// Queue Configuration Types
// ============================================================================

export interface QueueConfig {
    redis: RedisOptions;
    workers?: {
        subscription?: WorkerConfig;
        email?: WorkerConfig;
        notification?: WorkerConfig;
        scheduled?: WorkerConfig;
        aiPipeline?: WorkerConfig;
    };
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
    metadata?: Record<string, any>;
}

// Subscription Job Types
export interface SubscriptionJobData extends BaseJobData {
    jobType:
        | "cancel-expired"
        | "activate-scheduled"
        | "cancel-paypal"
        | "expire-trials"
        | "process-webhook"
        | "activate-paid"
        | "cleanup-duplicate-active";
    subscriptionId?: string;
    planId?: string;
}

// Email Job Types
export interface EmailJobData extends BaseJobData {
    recipientEmail: string;
    subject: string;
    body: string;
    template?: "custom" | "workspaceInvite" | "verification";
    templateData?: Record<string, any>;
    itemData?: Record<string, any>;
}

// Notification Job Types
export interface NotificationJobData extends BaseJobData {
    recipientId: string;
    title: string;
    message: string;
    type?: "info" | "success" | "warning" | "error";
    priority?: "low" | "normal" | "high";
    relatedItem?: {
        category: string;
        itemId: string;
    };
}

// Generic Job Data (for config-driven jobs)
export interface GenericJobData extends BaseJobData {
    category: string;
    itemId?: string;
    data: Record<string, any>;
}

// Scheduled Job Types (for global recurring jobs)
export interface ScheduledJobData extends BaseJobData {
    jobType: string; // e.g., "notification-digest", "cleanup-expired", etc.
    jobName: string; // Unique identifier for the job
    data?: Record<string, any>; // Optional job-specific data
}

// Email Ingest Job Types (for Gmail integration)
export interface EmailIngestJobData {
    type: "EMAIL_INGEST";
    integrationId: string;
    historyId: string;
}

// Gmail Watch Renewal Job Types
export interface GmailWatchRenewalJobData {
    jobType: "gmail-watch-renewal";
    tenantId: string;
}

// AI Pipeline Job Types
export interface AiPipelineJobData {
    type: "AI_CLASSIFY" | "AI_BUILD_CONTEXT" | "AI_GENERATE_DRAFT" | "AI_VALIDATE" | "AI_SEND_REPLY";
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    draftId?: string;
}

export type JobData =
    | SubscriptionJobData
    | EmailJobData
    | NotificationJobData
    | GenericJobData
    | ScheduledJobData
    | EmailIngestJobData
    | GmailWatchRenewalJobData
    | AiPipelineJobData;

// ============================================================================
// Job Result Types
// ============================================================================

export interface JobResult {
    success: boolean;
    message?: string;
    data?: any;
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
// Tenant Fairness Types
// ============================================================================

export interface TenantFairnessConfig {
    /** Max concurrent AI pipeline jobs per tenant (default: 1) */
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
    data: Record<string, any>;
    condition?: {
        path: string;
        equals?: any;
        notEquals?: any;
    };
}
