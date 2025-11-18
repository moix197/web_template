// Email Worker for BullMQ
// Handles async email sending with retries

import { QueueManager } from "@moix197/queue";
import { QUEUE_NAMES } from "@moix197/queue";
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
    job: any,
    config: EmailWorkerConfig
): Promise<any> {
    const jobData: EmailJobData = job.data;

    console.log(
        `[EmailWorker] Processing job: ${job.id}, type: ${jobData.jobType}, to: ${jobData.to}`
    );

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

            default:
                throw new Error(
                    `Unknown email job type: ${(jobData as any).jobType}`
                );
        }

        console.log(`[EmailWorker] Job ${job.id} completed:`, result);

        return {
            success: true,
            messageId: result.messageId,
            to: jobData.to,
        };
    } catch (error) {
        console.error(`[EmailWorker] Job ${job.id} failed:`, error);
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
    console.log("[EmailWorkers] Initializing email workers...");

    try {
        // Register email worker with BullMQ
        QueueManager.registerWorker(
            QUEUE_NAMES.EMAIL,
            (job) => emailProcessor(job, config),
            parseInt(process.env.QUEUE_CONCURRENCY_EMAIL || "10")
        );

        console.log("[EmailWorkers] Worker registered successfully");
    } catch (error) {
        console.error("[EmailWorkers] Failed to initialize email workers:", error);
        throw error;
    }
}
