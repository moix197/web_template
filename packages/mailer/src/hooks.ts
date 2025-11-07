import { getByPath } from "@moix197/helpers";
// Import backend-only helpers directly (not from public exports to avoid frontend bundling issues)
import {
	resolveRecipients,
	getUserEmail,
	RecipientsConfig,
} from "@moix197/helpers/src/recipientHelpers";
import { sendEmailFromHook, EmailConfig } from "./emailHelpers";
import {
	sendWorkspaceInviteEmail,
	sendVerificationEmail,
	sendCustomEmail,
} from "./mailer";

/**
 * Email hook parameters
 */
export interface EmailHookParams {
	recipients: RecipientsConfig;
	email: EmailConfig;
	condition?: {
		path: string;
		equals: any;
	};
	triggerFields?: string[];
	itemData: Record<string, any>;
	changedFields?: string[];
	user?: any;
	models: any;
}

/**
 * Email hook result
 */
export interface EmailHookResult {
	success: boolean;
	emailsSent: number;
	errors?: string[];
}

/**
 * Handle email hook from lifecycle hooks
 * Called by addValuesFromConfig.ts when type="sendEmail"
 */
export async function handleEmailHook(
	params: EmailHookParams
): Promise<EmailHookResult> {
	const {
		recipients,
		email,
		condition,
		triggerFields,
		itemData,
		changedFields,
		user,
		models,
	} = params;

	const result: EmailHookResult = {
		success: true,
		emailsSent: 0,
		errors: [],
	};

	try {
		// Check optional condition
		if (condition) {
			const fieldValue = getByPath(itemData, condition.path);
			if (fieldValue !== condition.equals) {
				console.log(
					`[handleEmailHook] Condition not met: ${condition.path} !== ${condition.equals}`
				);
				return result; // Skip if condition not met
			}
		}

		// Check triggerFields (for afterUpdate hooks)
		if (triggerFields && Array.isArray(triggerFields)) {
			if (
				!changedFields ||
				!triggerFields.some((field: string) =>
					changedFields.includes(field)
				)
			) {
				console.log(
					`[handleEmailHook] Trigger fields not changed: ${triggerFields.join(", ")}`
				);
				return result; // Skip if none of the trigger fields changed
			}
		}

		// Resolve recipient IDs using generic helper
		const recipientIds = await resolveRecipients(
			recipients,
			itemData,
			user,
			models
		);

		if (!recipientIds || recipientIds.length === 0) {
			console.warn("[handleEmailHook] No recipients found.");
			return result;
		}

		// Prepare mailer functions object
		const mailerFunctions = {
			sendWorkspaceInviteEmail,
			sendVerificationEmail,
			sendCustomEmail,
		};

		// Send email to each recipient
		for (const recipientId of recipientIds) {
			const recipientEmail = await getUserEmail(
				recipientId.toString(),
				models
			);

			if (!recipientEmail) {
				const error = `No email found for recipient: ${recipientId}`;
				console.warn(`[handleEmailHook] ${error}`);
				result.errors = result.errors || [];
				result.errors.push(error);
				continue;
			}

			// Send email (with error isolation)
			const emailResult = await sendEmailFromHook(
				recipientEmail,
				email,
				itemData,
				mailerFunctions
			);

			if (emailResult.success) {
				console.log(
					`[handleEmailHook] Email sent successfully to ${recipientEmail}: ${emailResult.messageId}`
				);
				result.emailsSent++;
			} else {
				const error = `Failed to send email to ${recipientEmail}: ${emailResult.error}`;
				console.error(`[handleEmailHook] ${error}`);
				result.errors = result.errors || [];
				result.errors.push(error);
			}
		}

		// Set success to false if we had errors
		if (result.errors && result.errors.length > 0) {
			result.success = false;
		}

		return result;
	} catch (error: any) {
		console.error("[handleEmailHook] Error processing email hook:", error);
		return {
			success: false,
			emailsSent: result.emailsSent,
			errors: [error.message || "Unknown error"],
		};
	}
}
