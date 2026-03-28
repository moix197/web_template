// Scheduled Job Worker for BullMQ
// Handles global recurring jobs (daily digests, cleanup tasks, etc.)

import { QueueManager } from "@moix197/queue/server";
import { SCHEDULED_QUEUE } from "../constants";
import {
    sendDailyNotificationDigest,
    sendDailyTasksDigest,
} from "../helpers/scheduledJobs";
import type { ScheduledJobDependencies } from "../helpers/scheduledJobs";

interface ScheduledJobWorkerConfig {
    models: any;
    systemTenantId: string;
    getDataFromDb: any;
}

/**
 * Scheduled job data structure
 */
export interface ScheduledEmailJobData {
    jobType: string; // Type of job to process
    jobName: string; // Unique job identifier
    data?: Record<string, any>; // Optional job-specific data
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
    job: any,
    config: ScheduledJobWorkerConfig
): Promise<any> {
    const { models, systemTenantId, getDataFromDb } = config;
    const jobData: ScheduledEmailJobData = job.data;

    console.log(
        `[ScheduledJobWorker] Processing job: ${job.id}, type: ${jobData.jobType}, name: ${jobData.jobName}`
    );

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
                result = await sendDailyNotificationDigest(deps, jobData.data);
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

        console.log(
            `[ScheduledJobWorker] Job ${job.id} completed:`,
            result
        );

        return result;
    } catch (error) {
        console.error(`[ScheduledJobWorker] Job ${job.id} failed:`, error);
        throw error; // Let BullMQ handle retries
    }
}

/**
 * Initialize scheduled job workers
 *
 * Registers worker with BullMQ to process scheduled jobs
 *
 * @param config - Worker configuration (models, systemTenantId, getDataFromDb)
 */
export async function initializeScheduledJobWorkers(
    config: ScheduledJobWorkerConfig
): Promise<void> {
    console.log("[ScheduledJobWorkers] Initializing scheduled job workers...");

    try {
        // Register scheduled job worker with BullMQ
        // Concurrency set to 1 to prevent duplicate digest emails and ensure sequential processing
        QueueManager.registerWorker(
            SCHEDULED_QUEUE,
            (job) => scheduledJobProcessor(job, config),
            parseInt(process.env.QUEUE_CONCURRENCY_SCHEDULED || "1")
        );

        console.log("[ScheduledJobWorkers] Worker registered successfully");
    } catch (error) {
        console.error(
            "[ScheduledJobWorkers] Failed to initialize scheduled job workers:",
            error
        );
        throw error;
    }
}
