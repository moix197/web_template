// Email Worker for BullMQ
// Handles async email sending with retries

import { QueueManager } from "@moix197/queue/server";
import type { QueueJob } from "@moix197/queue";
import { logger } from "@moix197/observability/server";
import { EMAIL_QUEUE } from "../constants";
import {
    sendCustomEmail,
    sendWorkspaceInviteEmail,
    sendVerificationEmail,
} from "../mailer";

interface EmailWorkerConfig {
    // Can add models or other dependencies if needed in the future
}

/**
 * Email job data types
 */
export type EmailJobData =
    | {
          jobType: "custom";
          to: string;
          subject: string;
          html: string;
      }
    | {
          jobType: "workspaceInvite";
          to: string;
          workspaceName: string;
          approveUrl: string;
      }
    | {
          jobType: "verification";
          to: string;
          magicLink: string;
          appName?: string;
      };

/**
 * Email processor - handles all email job types
 *
 * Job Types:
 * - custom: Send custom HTML email
 * - workspaceInvite: Send workspace invite with template
 * - verification: Send magic link verification email
 */
async function emailProcessor(
    job: QueueJob<EmailJobData>,
    config: EmailWorkerConfig
): Promise<{ success: true; messageId: string | undefined }> {
    const jobData: EmailJobData = job.data;

    logger.info(`[EmailWorker] Processing job: ${job.id}, type: ${jobData.jobType}`, {
        jobId: job.id,
        jobType: jobData.jobType,
        to: "[REDACTED]",
    });

    try {
        let result;

        switch (jobData.jobType) {
            case "custom":
                result = await sendCustomEmail({
                    to: jobData.to,
                    subject: jobData.subject,
                    html: jobData.html,
                });
                break;

            case "workspaceInvite":
                result = await sendWorkspaceInviteEmail({
                    to: jobData.to,
                    workspaceName: jobData.workspaceName,
                    approveUrl: jobData.approveUrl,
                });
                break;

            case "verification":
                result = await sendVerificationEmail({
                    to: jobData.to,
                    magicLink: jobData.magicLink,
                    appName: jobData.appName,
                });
                break;

            default: {
                // `jobData` is `never` here; the value is untyped runtime data.
                const unexpected: { jobType?: unknown } = jobData;
                throw new Error(
                    `Unknown email job type: ${String(unexpected.jobType)}`
                );
            }
        }

        logger.info(`[EmailWorker] Job ${job.id} completed`, {
            jobId: job.id,
            messageId: result.messageId,
        });

        return {
            success: true,
            messageId: result.messageId,
        };
    } catch (error) {
        logger.error(`[EmailWorker] Job ${job.id} failed`, {
            jobId: job.id,
            error: String(error),
        });
        throw error; // Let BullMQ handle retries
    }
}

/**
 * Initialize email workers
 *
 * Registers email worker with BullMQ
 *
 * @param config - Worker configuration (optional)
 */
export async function initializeEmailWorkers(
    config: EmailWorkerConfig = {}
): Promise<void> {
    logger.info("[EmailWorkers] Initializing email workers...");

    try {
        // Register email worker with BullMQ
        QueueManager.registerWorker(
            EMAIL_QUEUE,
            (job: QueueJob<EmailJobData>) => emailProcessor(job, config),
            parseInt(process.env.QUEUE_CONCURRENCY_EMAIL || "10")
        );

        logger.info("[EmailWorkers] Worker registered successfully");
    } catch (error) {
        logger.error("[EmailWorkers] Failed to initialize email workers", { error: String(error) });
        throw error;
    }
}
