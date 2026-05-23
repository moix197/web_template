// Queue Adapter for Email Sending
// Provides queue-based email sending with sync fallback for reliability

import type { EmailJobData } from "./workers/emailWorker";
import { logger } from "@moix197/observability/server";
import { EMAIL_QUEUE } from "./constants";
import {
    sendCustomEmail,
    sendWorkspaceInviteEmail,
    sendVerificationEmail,
} from "./mailer";

// Lazy import to avoid circular dependencies and allow runtime checks
let addJobFunction: any = null;
let QueueManagerInstance: any = null;

/**
 * Initialize queue imports (lazy loading)
 * Only loads @moix197/queue if it's available
 */
function initializeQueueImports() {
    if (addJobFunction) return true;

    try {
        const queueModule = require("@moix197/queue/server");
        addJobFunction = queueModule.addJob;
        QueueManagerInstance = queueModule.QueueManager;
        return true;
    } catch (error) {
        logger.warn("[QueueAdapter] Queue package not available, using sync fallback");
        return false;
    }
}

/**
 * Check if queue system is available and initialized
 */
function isQueueAvailable(): boolean {
    if (!initializeQueueImports()) return false;

    try {
        return QueueManagerInstance?.isInitialized?.() || false;
    } catch (error) {
        return false;
    }
}

/**
 * Send email via queue (async) or fallback to sync
 *
 * @param emailData - Email job data with type and parameters
 * @returns Promise with success status
 */
export async function queueEmail(
    emailData: EmailJobData
): Promise<{ success: boolean; messageId?: string; error?: string; mode: "queue" | "sync" }> {
    // Try queue first
    if (isQueueAvailable()) {
        try {
            await addJobFunction(
                EMAIL_QUEUE,
                `send-${emailData.jobType}`,
                emailData,
                {
                    attempts: 3,
                    backoff: {
                        type: "exponential",
                        delay: 5000,
                    },
                }
            );

            logger.info(`[QueueAdapter] Email queued: ${emailData.jobType}`, {
                jobType: emailData.jobType,
                to: "[REDACTED]",
            });

            return {
                success: true,
                mode: "queue",
            };
        } catch (error) {
            logger.error(`[QueueAdapter] Failed to queue email, falling back to sync`, {
                jobType: emailData.jobType,
                error: String(error),
            });
            // Fall through to sync sending
        }
    }

    // Sync fallback
    logger.info(`[QueueAdapter] Sending email synchronously: ${emailData.jobType}`, {
        jobType: emailData.jobType,
        to: "[REDACTED]",
    });

    try {
        let result;

        switch (emailData.jobType) {
            case "custom":
                result = await sendCustomEmail({
                    to: emailData.to,
                    subject: emailData.subject,
                    html: emailData.html,
                });
                break;

            case "workspaceInvite":
                result = await sendWorkspaceInviteEmail({
                    to: emailData.to,
                    workspaceName: emailData.workspaceName,
                    approveUrl: emailData.approveUrl,
                });
                break;

            case "verification":
                result = await sendVerificationEmail({
                    to: emailData.to,
                    magicLink: emailData.magicLink,
                    appName: emailData.appName,
                });
                break;

            default:
                throw new Error(
                    `Unknown email job type: ${(emailData as any).jobType}`
                );
        }

        return {
            success: true,
            messageId: result.messageId,
            mode: "sync",
        };
    } catch (error) {
        logger.error(`[QueueAdapter] Failed to send email`, { error: String(error) });
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
            mode: "sync",
        };
    }
}

/**
 * Helper: Queue custom email
 */
export async function queueCustomEmail(params: {
    to: string;
    subject: string;
    html: string;
}) {
    return queueEmail({
        jobType: "custom",
        ...params,
    });
}

/**
 * Helper: Queue workspace invite email
 */
export async function queueWorkspaceInviteEmail(params: {
    to: string;
    workspaceName: string;
    approveUrl: string;
}) {
    return queueEmail({
        jobType: "workspaceInvite",
        ...params,
    });
}

/**
 * Helper: Queue verification email
 */
export async function queueVerificationEmail(params: {
    to: string;
    magicLink: string;
    appName?: string;
}) {
    return queueEmail({
        jobType: "verification",
        ...params,
    });
}
