import { Types } from "mongoose";
import type { IdLike } from "@moix197/helpers";
import { getByPathStrict } from "@moix197/helpers/src/utils";
import {
	RecipientsConfig,
	resolveRecipients,
	getUserDisplay,
} from "./recipientHelpers";
import type { HookModelRegistry } from "./src/hookEngineTypes";
import type { HookRead } from "./src/tenantPinnedRead";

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
		itemId: string; // Path to ID field in itemValues
	};
}

/**
 * A fully built notification ready to be inserted into the `notifications`
 * collection. Callers decide whether to persist via `dbOperations` batch (inside
 * a transaction) or via direct `addItemToDb` calls.
 */
export interface NotificationRecord {
	recipientId: IdLike;
	recipientDisplay: { name?: string; email?: string };
	senderId: Types.ObjectId | string | null;
	senderDisplay: { name?: string; email?: string } | null;
	title: string;
	message: string;
	type: "info" | "success" | "warning" | "error";
	priority: "low" | "normal" | "high";
	relatedItem: {
		category: string;
		itemId: unknown;
		itemTitle?: string;
	};
	deduplicationKey?: string;
	tenantId: unknown;
	read: boolean;
	createdAt: Date;
}

export interface BuildNotificationsArgs {
	recipients: RecipientsConfig;
	notification: NotificationConfig;
	/**
	 * The record that triggered the notification. Used for:
	 * 1. String interpolation context (e.g. `{from.email}`, `{subject}`)
	 * 2. Resolving `linkTo.itemId` via `getByPath`
	 * 3. Tenant scoping (via `itemValues.tenantId`)
	 */
	itemValues: Record<string, unknown>;
	/**
	 * Optional sender context. When omitted, `senderId` and `senderDisplay` are
	 * set explicitly to `null` to distinguish system-generated notifications
	 * from bugs.
	 */
	sender?: {
		id?: Types.ObjectId | string | null;
		display?: { name?: string; email?: string } | null;
	};
	/**
	 * When provided, included on each built notification for idempotency. Pair
	 * with the partial unique compound index `(recipientId, deduplicationKey)`
	 * on the notifications collection.
	 */
	deduplicationKey?: string;
	models: HookModelRegistry | undefined;
	/**
	 * Optional read callback — required only for the `"members"` and
	 * `"relatedMembers"` recipient types. Not needed for `"roles"`.
	 */
	getDataFromDb?: HookRead;
}

/**
 * Interpolate a template string. Unlike the shared `interpolateString` helper
 * (which leaves unresolved `{foo}` placeholders literal), this variant replaces
 * missing values with an empty string — safer for user-facing notification
 * content. Callers should pre-populate sensible defaults in `itemValues` (e.g.
 * `subject: email.subject || "(no subject)"`) when a hard fallback is needed.
 */
function interpolateWithEmptyFallback(
	template: string,
	data: Record<string, unknown>
): string {
	if (!template) return "";
	return template.replace(/\{([^}]+)\}/g, (_match, path: string) => {
		const value = getByPathStrict(data, String(path).trim());
		if (value === undefined || value === null || value === "") return "";
		return String(value);
	});
}

/**
 * Build notification records for all recipients of a given config.
 *
 * Flow:
 *   1. Resolve recipient IDs via `resolveRecipients` (roles/members/etc.)
 *   2. Fetch each recipient's display data in parallel via `getUserDisplay`
 *   3. Interpolate title/message/linkTo.category against `itemValues`
 *   4. Return a typed array of `NotificationRecord` — caller decides persistence
 *
 * This function is pure w.r.t. persistence: it reads from DB (recipient lookup
 * + display) but never writes. Used by both the `sendNotification` config hook
 * and external callers (e.g. the AI pipeline orchestrator).
 */
export async function buildNotifications(
	args: BuildNotificationsArgs
): Promise<NotificationRecord[]> {
	const {
		recipients,
		notification,
		itemValues,
		sender,
		deduplicationKey,
		models,
		getDataFromDb,
	} = args;

	// User proxy passed to resolveRecipients — only needed for the "self" type,
	// but we build it unconditionally to keep the call site simple.
	const userProxy = sender?.id
		? {
				userTenant: {
					_id: sender.id,
					tenantId: itemValues.tenantId,
				},
			}
		: undefined;

	let recipientIds: IdLike[] = [];
	try {
		recipientIds = await resolveRecipients(
			recipients,
			itemValues,
			userProxy,
			models,
			getDataFromDb
		);
	} catch (err) {
		console.error("[buildNotifications] Error resolving recipients:", err);
		return [];
	}

	if (recipientIds.length === 0) return [];

	// Parallel display fetches — avoids N sequential round-trips for large
	// recipient sets. `getUserDisplay` returns `{}` on failure, so a single
	// failed lookup does not reject the Promise.all.
	const displays = await Promise.all(
		recipientIds.map((id) => getUserDisplay(id, models))
	);

	// Explicit null for senderId/senderDisplay distinguishes system
	// notifications (pipeline/background job) from buggy missing values.
	const senderId: Types.ObjectId | string | null = sender?.id ?? null;
	const senderDisplay: { name?: string; email?: string } | null =
		sender?.display ?? null;

	const title = interpolateWithEmptyFallback(notification.title, itemValues);
	const message = interpolateWithEmptyFallback(
		notification.message,
		itemValues
	);
	const linkCategory = interpolateWithEmptyFallback(
		notification.linkTo.category,
		itemValues
	);
	const linkItemId = getByPathStrict(itemValues, notification.linkTo.itemId);
	// Unchecked item values: the notifications model casts the title to a string on insert.
	const itemTitle =
		(getByPathStrict(itemValues, "title") as string | undefined) ||
		(getByPathStrict(itemValues, "name") as string | undefined) ||
		"";

	const now = new Date();

	return recipientIds.map((recipientId, i) => {
		const record: NotificationRecord = {
			tenantId: itemValues.tenantId,
			recipientId,
			recipientDisplay: displays[i] || {},
			senderId,
			senderDisplay,
			title,
			message,
			type: notification.type || "info",
			priority: notification.priority || "normal",
			relatedItem: {
				category: linkCategory,
				itemId: linkItemId,
				itemTitle,
			},
			read: false,
			createdAt: now,
		};
		if (deduplicationKey) {
			record.deduplicationKey = deduplicationKey;
		}
		return record;
	});
}

// Re-export generic helpers for backwards compatibility
export type { RecipientsConfig } from "./recipientHelpers";
export { getUserDisplay } from "./recipientHelpers";
