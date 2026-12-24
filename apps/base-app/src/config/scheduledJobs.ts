// Global Scheduled Jobs Configuration
// Jobs that run on cron schedules independent of item lifecycle events

import { CRON_PATTERNS } from "@moix197/queue/server";
import { EMAIL_INGEST_QUEUE } from "@moix197/email-integrations/server";
import { AI_PIPELINE_QUEUE } from "@moix197/ai-email/server";
import { SUBSCRIPTION_QUEUE } from "@moix197/payments/server";

/**
 * Global Scheduled Job Definition
 */
export interface ScheduledJob {
    /**
     * Unique job identifier
     */
    name: string;

    /**
     * Human-readable description
     */
    description: string;

    /**
     * Job type (used by processor to determine what function to call)
     */
    jobType: string;

    /**
     * Cron pattern for scheduling
     * Examples:
     * - "0 9 * * *" - Daily at 9 AM
     * - "0 * * * *" - Every hour
     * - "* /15 * * * *" - Every 15 minutes
     */
    schedule: string;

    /**
     * Enable/disable this job
     * Useful for turning off specific jobs without deleting config
     */
    enabled: boolean;

    /**
     * Optional: Additional data to pass to the job processor
     */
    data?: Record<string, unknown>;

    /**
     * Optional: Environment variable to override schedule
     * Example: "SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON"
     */
    scheduleEnvVar?: string;

    /**
     * Optional: Environment variable to enable/disable job
     * Example: "ENABLE_NOTIFICATION_DIGEST"
     */
    enabledEnvVar?: string;

    /**
     * Optional: Override which queue this job is registered in.
     * Defaults to SCHEDULED_QUEUE when not specified.
     */
    queueName?: string;
}

const NOTIFICATION_DIGEST_JOB = "daily-notification-digest";
const UNFINISHED_PAYMENTS_JOB = "check-unfinished-payments";

/**
 * Registry of all global scheduled jobs
 *
 * Add new global recurring jobs here. Each job will be automatically
 * registered with BullMQ during app initialization.
 *
 * Jobs are processed by the scheduled job worker in mailer package.
 */
export const scheduledJobs: ScheduledJob[] = [
    // Gmail watch renewal — renews Pub/Sub watches expiring within 24 hours
    {
        name: "gmail-watch-renewal",
        description: "Renew Gmail Pub/Sub watches expiring within the next 24 hours",
        jobType: "gmail-watch-renewal",
        schedule: CRON_PATTERNS.HOURLY,
        enabled: true,
        queueName: EMAIL_INGEST_QUEUE,
    },

    // AI discarded email cleanup — deletes old discarded emails and their AI drafts
    {
        name: "ai-email-cleanup",
        description: "Delete old discarded emails and their AI drafts",
        jobType: "ai-email-cleanup",
        schedule: "0 3 * * *",                              // Default: 3am daily
        enabled: true,
        scheduleEnvVar: "DISCARD_CLEANUP_CRON",              // Override via env
        enabledEnvVar: "ENABLE_DISCARD_EMAIL_CLEANUP",       // Toggle via env
        queueName: AI_PIPELINE_QUEUE,
    },

    // AI stalled pipeline recovery — re-enqueues drafts stuck in intermediate states
    {
        name: "ai-stalled-recovery",
        description: "Recover AI email pipeline drafts stuck in intermediate states for over 10 minutes",
        jobType: "ai-stalled-recovery",
        schedule: "*/5 * * * *", // Every 5 minutes
        enabled: true,
        enabledEnvVar: "ENABLE_AI_STALLED_RECOVERY",
        queueName: AI_PIPELINE_QUEUE,
    },

    // Daily summary email of unread notifications. At most one per person and UTC
    // day, however often this runs: the first run of the day sends, the later
    // ones retry what failed or finish what was left, and otherwise do nothing.
    {
        name: NOTIFICATION_DIGEST_JOB,
        description:
            "Send a daily summary email to people with unread notifications",
        jobType: "notification-digest",
        schedule: "*/15 9-11 * * *", // Every 15 minutes from 9:00 to 11:45 UTC
        enabled: true,
        scheduleEnvVar: "SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON",
        enabledEnvVar: "ENABLE_NOTIFICATION_DIGEST",
        data: {
            // Send only from this many unread notifications on
            minNotifications: 1,
        },
    },

    // Asks the payment provider what became of captures and payments left
    // without an end, and records it. Looks up only: never charges or refunds.
    {
        name: UNFINISHED_PAYMENTS_JOB,
        description: "Find out what became of unfinished payments and record it",
        jobType: "check-unfinished-payments",
        schedule: CRON_PATTERNS.EVERY_15_MINUTES,
        enabled: true,
        scheduleEnvVar: "SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON",
        enabledEnvVar: "ENABLE_UNFINISHED_PAYMENTS_CHECK",
        queueName: SUBSCRIPTION_QUEUE,
    },

    // Example: Daily tasks digest (disabled by default)
    // Sends email to users with upcoming tasks (due within 7 days)
    // Do NOT activate as is: see the note on sendDailyTasksDigest (@moix197/mailer)
    /*
    {
        name: "daily-tasks-digest",
        description: "Send daily email digest of upcoming tasks to assignees",
        jobType: "tasks-digest",
        schedule: "0 8 * * *", // Daily at 8 AM
        enabled: false,
        scheduleEnvVar: "SCHEDULED_JOBS_TASKS_DIGEST_CRON",
        enabledEnvVar: "ENABLE_TASKS_DIGEST",
        data: {
            daysAhead: 7, // Tasks due within next 7 days
        },
    },
    */

    // Example: Weekly cleanup job (disabled by default)
    // Uncomment and customize as needed
    /*
    {
        name: "weekly-cleanup",
        description: "Clean up expired sessions and old data",
        jobType: "cleanup-expired",
        schedule: CRON_PATTERNS.WEEKLY, // Sunday at midnight
        enabled: false,
        scheduleEnvVar: "SCHEDULED_JOBS_CLEANUP_CRON",
        enabledEnvVar: "ENABLE_WEEKLY_CLEANUP",
    },
    */

    // Example: Hourly report generation (disabled by default)
    /*
    {
        name: "hourly-metrics",
        description: "Generate and cache system metrics",
        jobType: "generate-metrics",
        schedule: CRON_PATTERNS.HOURLY,
        enabled: false,
        scheduleEnvVar: "SCHEDULED_JOBS_METRICS_CRON",
        enabledEnvVar: "ENABLE_HOURLY_METRICS",
    },
    */
];

/**
 * Get effective schedule for a job (respects environment variable override)
 */
export function getJobSchedule(job: ScheduledJob): string {
    const override = job.scheduleEnvVar
        ? process.env[job.scheduleEnvVar]
        : undefined;
    if (override) {
        return override;
    }
    return job.schedule;
}

/**
 * Check if job is enabled (respects environment variable override)
 */
export function isJobEnabled(job: ScheduledJob): boolean {
    if (job.enabledEnvVar && process.env[job.enabledEnvVar] !== undefined) {
        return process.env[job.enabledEnvVar] === "true";
    }
    return job.enabled;
}

const isEnabledByName = (name: string): boolean => scheduledJobs.some((job) => job.name === name && isJobEnabled(job));

/** `ENABLE_NOTIFICATION_DIGEST`: unset or "true" is on, anything else (also blank) is off. */
export function isNotificationDigestEnabled(): boolean {
    return isEnabledByName(NOTIFICATION_DIGEST_JOB);
}

/** `ENABLE_UNFINISHED_PAYMENTS_CHECK`, read the same way. */
export function isUnfinishedPaymentsCheckEnabled(): boolean {
    return isEnabledByName(UNFINISHED_PAYMENTS_JOB);
}
