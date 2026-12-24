// Scheduled Job Worker for BullMQ
// Handles global recurring jobs (daily digests, cleanup tasks, etc.)

import { QueueManager } from "@moix197/queue/server";
import type { QueueJob } from "@moix197/queue";
import { logger } from "@moix197/observability/server";
import { SCHEDULED_QUEUE } from "../constants";
import { sendDailyNotificationDigest } from "../helpers/notificationDigest";
import type { DigestJobResult, NotificationDigestDeps } from "../helpers/notificationDigest";
import { sendDailyTasksDigest } from "../helpers/scheduledJobs";
import type { ScheduledJobDependencies } from "../helpers/scheduledJobs";

interface ScheduledJobWorkerConfig {
    models: ScheduledJobDependencies["models"];
    systemTenantId: string;
    getDataFromDb: ScheduledJobDependencies["getDataFromDb"];
    /** What the daily summary of unread notifications needs from the app. */
    notificationDigest: NotificationDigestDeps;
}

/**
 * Scheduled job data structure
 */
export interface ScheduledEmailJobData {
    jobType: string; // Type of job to process
    jobName: string; // Unique job identifier
    data?: Record<string, unknown>; // Optional job-specific data
}

/**
 * Scheduled job processor - handles all global recurring jobs
 *
 * Job Types:
 * - notification-digest: Send daily email digest of unread notifications
 * - cleanup-expired: Clean up expired sessions/data (future)
 * - generate-metrics: Generate system metrics (future)
 */
async function scheduledJobProcessor(
    job: QueueJob<ScheduledEmailJobData>,
    config: ScheduledJobWorkerConfig
): Promise<DigestJobResult> {
    const { models, systemTenantId, getDataFromDb } = config;
    const jobData = job.data;

    logger.info(`[ScheduledJobWorker] Processing job: ${job.id}`, {
        jobId: job.id,
        jobType: jobData.jobType,
        jobName: jobData.jobName,
    });

    // Prepare dependencies for job functions
    const deps: ScheduledJobDependencies = {
        getDataFromDb,
        models,
        systemTenantId,
    };

    try {
        let result;

        switch (jobData.jobType) {
            case "notification-digest":
                result = await sendDailyNotificationDigest(config.notificationDigest, jobData.data);
                break;

            case "tasks-digest":
                result = await sendDailyTasksDigest(deps, jobData.data);
                break;

            // Future job types can be added here:
            // case "cleanup-expired":
            //     result = await cleanupExpiredSessions(deps, jobData.data);
            //     break;
            //
            // case "generate-metrics":
            //     result = await generateSystemMetrics(deps, jobData.data);
            //     break;

            default:
                throw new Error(`Unknown job type: ${jobData.jobType}`);
        }

        logger.info(`[ScheduledJobWorker] Job ${job.id} completed`, { jobId: job.id });

        return result;
    } catch (error) {
        logger.error(`[ScheduledJobWorker] Job ${job.id} failed`, {
            jobId: job.id,
            error: String(error),
        });
        throw error; // Let BullMQ handle retries
    }
}

/**
 * Initialize scheduled job workers
 *
 * Registers worker with BullMQ to process scheduled jobs
 *
 * @param config - Worker configuration (models, systemTenantId, getDataFromDb, notificationDigest)
 */
export async function initializeScheduledJobWorkers(
    config: ScheduledJobWorkerConfig
): Promise<void> {
    logger.info("[ScheduledJobWorkers] Initializing scheduled job workers...");

    try {
        // Register scheduled job worker with BullMQ
        // One job at a time is enough; the jobs themselves guard against duplicate emails
        QueueManager.registerWorker(
            SCHEDULED_QUEUE,
            (job: QueueJob<ScheduledEmailJobData>) => scheduledJobProcessor(job, config),
            parseInt(process.env.QUEUE_CONCURRENCY_SCHEDULED || "1")
        );

        logger.info("[ScheduledJobWorkers] Worker registered successfully");
    } catch (error) {
        logger.error("[ScheduledJobWorkers] Failed to initialize scheduled job workers", { error: String(error) });
        throw error;
    }
}
