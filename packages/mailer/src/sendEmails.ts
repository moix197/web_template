// Reusable Email Sending Utility
// Provides flexible email sending with auto-strategy selection

import { interpolateString } from "@moix197/helpers";
import { interpolateHtml } from "@moix197/helpers/src/interpolateHtml";
import { logger } from "@moix197/observability/server";
import { processInBatchesWithProgress } from "@moix197/helpers/src/batchProcessing";
import { getUserEmail } from "@moix197/server-helpers";
import { queueEmail, queueCustomEmail, queueWorkspaceInviteEmail, queueVerificationEmail } from "./queueAdapter";
import type { EmailJobData } from "./workers/emailWorker";
import { getMailConfig } from "./config";
import { buildBrandedEmail } from "./emailTemplates";
import { getErrorMessage } from "./errorMessage";

/**
 * Email sending strategy
 * - auto: Smart selection (≤3 sequential, >3 queue)
 * - sequential: Wait for each email one-by-one
 * - batch: Wait but send in parallel (50 concurrent)
 * - queue: Fire-and-forget (async via BullMQ)
 */
export type EmailSendingStrategy = "auto" | "sequential" | "batch" | "queue";

/**
 * Options for sendEmails utility
 */
export interface SendEmailsOptions {
	/** Recipients (email addresses OR userTenant IDs) */
	recipients: string[];

	/** Email subject (supports {field} interpolation) */
	subject: string;

	/** Email body HTML (supports {field} interpolation) */
	body?: string;

	/** Predefined template type */
	template?: "custom" | "workspaceInvite" | "verification";

	/** Template data for predefined templates */
	templateData?: Record<string, string>;

	/** Sending strategy (default: "auto") */
	strategy?: EmailSendingStrategy;

	/** Item data for string interpolation */
	itemData?: Record<string, unknown>;

	/** Models for recipient ID → email resolution */
	models?: Record<string, unknown>;

	/** Batch size for batch/parallel sending (default: 50) */
	batchSize?: number;

	/** Use branded template wrapper (default: true) */
	useBrandedTemplate?: boolean;

	/** Branding customization options */
	brandingOptions?: {
		/** Custom app name (defaults to SYSTEM_TENANT_NAME) */
		appName?: string;
		/** Primary brand color (hex) */
		brandColor?: string;
		/** Show footer links (Privacy, Terms, etc.) */
		showFooterLinks?: boolean;
		/** Custom footer text */
		footerText?: string;
	};
}

/**
 * Result of sendEmails operation
 */
export interface SendEmailsResult {
	/** Number of emails successfully sent */
	sent: number;

	/** Number of emails that failed */
	failed: number;

	/** Number of emails queued (only for "queue" strategy) */
	queued?: number;

	/** Individual errors */
	errors: Array<{ recipient: string; error: string }>;

	/** Which strategy was used */
	strategyUsed: EmailSendingStrategy;
}

/**
 * Reusable email sending utility
 *
 * Sends emails with configurable strategies:
 * - Auto: ≤3 recipients = sequential, >3 = queue
 * - Sequential: One-by-one (waits for completion)
 * - Batch: Parallel batches of 50 (waits for completion)
 * - Queue: Fire-and-forget async (via BullMQ)
 *
 * @example
 * ```typescript
 * // Auto-strategy (will use sequential for 2 recipients)
 * await sendEmails({
 *   recipients: ["user1@example.com", "user2@example.com"],
 *   subject: "Welcome",
 *   body: "<h1>Hi</h1>"
 * });
 *
 * // Explicit batch (many recipients, need confirmation)
 * await sendEmails({
 *   recipients: userEmails, // 50 emails
 *   subject: "Newsletter",
 *   body: "<h1>Monthly Update</h1>",
 *   strategy: "batch"
 * });
 *
 * // Queue async (fire-and-forget)
 * await sendEmails({
 *   recipients: allUserEmails, // 1000 emails
 *   subject: "Announcement",
 *   body: "...",
 *   strategy: "queue"
 * });
 * ```
 */
export async function sendEmails(
	options: SendEmailsOptions
): Promise<SendEmailsResult> {
	const {
		recipients,
		subject,
		body,
		template = "custom",
		templateData,
		strategy = "auto",
		itemData = {},
		models,
		batchSize = 50,
		useBrandedTemplate = true,
		brandingOptions,
	} = options;

	// Validate inputs
	if (!recipients || recipients.length === 0) {
		return {
			sent: 0,
			failed: 0,
			errors: [],
			strategyUsed: strategy,
		};
	}

	// Auto-detect strategy
	let effectiveStrategy: EmailSendingStrategy = strategy;
	if (strategy === "auto") {
		effectiveStrategy = recipients.length <= 3 ? "sequential" : "queue";
		logger.debug(
			`[sendEmails] Auto-selected strategy: ${effectiveStrategy}`,
			{ effectiveStrategy, recipientCount: recipients.length }
		);
	}

	// Resolve recipients (convert IDs to emails if needed)
	const recipientEmails = await resolveRecipientEmails(recipients, models);

	// Interpolate subject
	const interpolatedSubject = interpolateString(subject, itemData);

	// Prepare email data based on template
	const emailDataFactory = (recipientEmail: string): EmailJobData => {
		if (template === "workspaceInvite") {
			const workspaceName = templateData?.workspaceName
				? interpolateString(templateData.workspaceName, itemData)
				: "Workspace";
			const approveUrl = templateData?.approveUrl
				? interpolateString(templateData.approveUrl, itemData)
				: "";

			return {
				jobType: "workspaceInvite",
				to: recipientEmail,
				workspaceName,
				approveUrl,
			};
		} else if (template === "verification") {
			const magicLink = templateData?.magicLink
				? interpolateString(templateData.magicLink, itemData)
				: "";
			const appName = templateData?.appName
				? interpolateString(templateData.appName, itemData)
				: getMailConfig().appName;

			return {
				jobType: "verification",
				to: recipientEmail,
				magicLink,
				appName,
			};
		} else {
			// Custom template
			if (!body) {
				throw new Error("Custom template requires 'body' field");
			}

			const interpolatedBody = interpolateHtml(body, itemData);

			// Wrap with branded template (default: true)
			const finalBody =
				useBrandedTemplate !== false
					? buildBrandedEmail(interpolatedBody, brandingOptions)
					: interpolatedBody;

			return {
				jobType: "custom",
				to: recipientEmail,
				subject: interpolatedSubject,
				html: finalBody,
			};
		}
	};

	// Send based on strategy
	switch (effectiveStrategy) {
		case "sequential":
			return await sendSequential(recipientEmails, emailDataFactory);

		case "batch":
			return await sendBatch(recipientEmails, emailDataFactory, batchSize);

		case "queue":
			return await sendQueue(recipientEmails, emailDataFactory);

		default:
			throw new Error(`Unknown strategy: ${effectiveStrategy}`);
	}
}

/**
 * Resolve recipient emails (handles both email addresses and userTenant IDs)
 */
async function resolveRecipientEmails(
	recipients: string[],
	models?: Record<string, unknown>
): Promise<Array<{ recipient: string; email: string | null }>> {
	const resolved: Array<{ recipient: string; email: string | null }> = [];

	for (const recipient of recipients) {
		// Check if it's already an email address
		if (recipient.includes("@")) {
			resolved.push({ recipient, email: recipient });
		} else {
			// Assume it's a userTenant ID - resolve to email
			if (!models) {
				logger.warn(
					`[sendEmails] Cannot resolve ID - models not provided`,
					{ recipient: "[REDACTED]" }
				);
				resolved.push({ recipient, email: null });
				continue;
			}

			const email = await getUserEmail(recipient, models);
			resolved.push({ recipient, email });
		}
	}

	return resolved;
}

/**
 * Send emails sequentially (one-by-one, wait for each)
 */
async function sendSequential(
	recipients: Array<{ recipient: string; email: string | null }>,
	emailDataFactory: (email: string) => EmailJobData
): Promise<SendEmailsResult> {
	const result: SendEmailsResult = {
		sent: 0,
		failed: 0,
		errors: [],
		strategyUsed: "sequential",
	};

	logger.info(
		`[sendEmails] Sending ${recipients.length} emails sequentially`,
		{ recipientCount: recipients.length }
	);

	for (const { recipient, email } of recipients) {
		if (!email) {
			result.failed++;
			result.errors.push({
				recipient,
				error: "No email address found",
			});
			continue;
		}

		try {
			const emailData = emailDataFactory(email);
			const sendResult = await queueEmail(emailData);

			if (sendResult.success) {
				result.sent++;
				logger.info(`[sendEmails] Sent email`, { to: "[REDACTED]" });
			} else {
				result.failed++;
				result.errors.push({
					recipient: email,
					error: sendResult.error || "Unknown error",
				});
			}
		} catch (error) {
			result.failed++;
			result.errors.push({
				recipient: email,
				error: getErrorMessage(error),
			});
			logger.error(`[sendEmails] Failed to send email`, { to: "[REDACTED]", error: String(error) });
		}
	}

	logger.info(
		`[sendEmails] Sequential complete`,
		{ sent: result.sent, failed: result.failed }
	);

	return result;
}

/**
 * Send emails in parallel batches (wait for completion)
 */
async function sendBatch(
	recipients: Array<{ recipient: string; email: string | null }>,
	emailDataFactory: (email: string) => EmailJobData,
	batchSize: number
): Promise<SendEmailsResult> {
	const result: SendEmailsResult = {
		sent: 0,
		failed: 0,
		errors: [],
		strategyUsed: "batch",
	};

	logger.info(
		`[sendEmails] Sending ${recipients.length} emails in batches`,
		{ recipientCount: recipients.length, batchSize }
	);

	// Filter out recipients without emails first
	const validRecipients: Array<{ recipient: string; email: string }> = [];
	for (const { recipient, email } of recipients) {
		if (!email) {
			result.failed++;
			result.errors.push({
				recipient,
				error: "No email address found",
			});
			continue;
		}
		validRecipients.push({ recipient, email });
	}

	if (validRecipients.length === 0) {
		return result;
	}

	// Process in batches
	const { summary } = await processInBatchesWithProgress(
		validRecipients,
		async ({ recipient, email }) => {
			try {
				const emailData = emailDataFactory(email);
				const sendResult = await queueEmail(emailData);

				if (sendResult.success) {
					result.sent++;
					return { success: true, recipient: email };
				} else {
					result.failed++;
					result.errors.push({
						recipient: email,
						error: sendResult.error || "Unknown error",
					});
					return { success: false, recipient: email };
				}
			} catch (error) {
				result.failed++;
				result.errors.push({
					recipient: email,
					error: getErrorMessage(error),
				});
				return { success: false, recipient: email };
			}
		},
		{
			batchSize,
			onProgress: (current, total) => {
				const percent = Math.round((current / total) * 100);
				logger.debug(
					`[sendEmails] Batch progress`,
					{ current, total, percent }
				);
			},
		}
	);

	logger.info(
		`[sendEmails] Batch complete`,
		{ sent: result.sent, failed: result.failed, durationMs: summary.duration }
	);

	return result;
}

/**
 * Queue emails asynchronously (fire-and-forget)
 */
async function sendQueue(
	recipients: Array<{ recipient: string; email: string | null }>,
	emailDataFactory: (email: string) => EmailJobData
): Promise<SendEmailsResult> {
	const result: SendEmailsResult & { queued: number } = {
		sent: 0,
		failed: 0,
		queued: 0,
		errors: [],
		strategyUsed: "queue",
	};

	logger.info(
		`[sendEmails] Queueing ${recipients.length} emails asynchronously`,
		{ recipientCount: recipients.length }
	);

	for (const { recipient, email } of recipients) {
		if (!email) {
			result.failed++;
			result.errors.push({
				recipient,
				error: "No email address found",
			});
			continue;
		}

		try {
			const emailData = emailDataFactory(email);
			const queueResult = await queueEmail(emailData);

			if (queueResult.success) {
				result.queued++;
				result.sent++; // Count as sent (even though it's queued)
			} else {
				result.failed++;
				result.errors.push({
					recipient: email,
					error: queueResult.error || "Failed to queue",
				});
			}
		} catch (error) {
			result.failed++;
			result.errors.push({
				recipient: email,
				error: getErrorMessage(error),
			});
		}
	}

	logger.info(
		`[sendEmails] Queue complete`,
		{ queued: result.queued, failed: result.failed }
	);

	return result;
}
