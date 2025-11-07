import { Types } from "mongoose";
import {
	RecipientsConfig,
	resolveRecipients,
	getUserDisplay,
} from "./recipientHelpers";

/**
 * Notification-specific configuration
 */
export interface NotificationConfig {
	title: string;
	message: string;
	type?: "info" | "success" | "warning" | "error";
	priority?: "low" | "normal" | "high";
	linkTo: {
		category: string;
		itemId: string; // Path to ID field in workingValues
	};
}

/**
 * Resolve recipient IDs for notifications
 * Wrapper around generic resolveRecipients for backwards compatibility
 * @deprecated Use resolveRecipients from recipientHelpers instead
 */
export async function resolveNotificationRecipients(
	recipientsConfig: RecipientsConfig,
	workingValues: Record<string, any>,
	user: any,
	models: any,
	getCb?: any
): Promise<Types.ObjectId[]> {
	return resolveRecipients(
		recipientsConfig,
		workingValues,
		user,
		models,
		getCb
	);
}

// Re-export generic helpers for backwards compatibility
export type { RecipientsConfig } from "./recipientHelpers";
export { getUserDisplay } from "./recipientHelpers";
