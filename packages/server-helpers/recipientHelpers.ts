import { Types } from "mongoose";
import { getByPath } from "@moix197/helpers";
import { getScopeMemberships } from "@moix197/helpers/src/membershipOperations";

/**
 * Generic recipients configuration
 * Can be used by notifications, emails, or any other feature that needs to target users
 */
export interface RecipientsConfig {
	type: "members" | "roles" | "specificUsers" | "relatedMembers" | "self";

	// For "members" type
	scope?: string;

	// For "roles" type
	roles?: string[];

	// For "specificUsers" type
	fields?: string[];

	// For "relatedMembers" type
	relationField?: string; // Field in current item that points to related item
}

/**
 * Resolve recipient IDs based on recipients configuration
 * Generic function that can be used by notifications, emails, etc.
 */
export async function resolveRecipients(
	recipientsConfig: RecipientsConfig,
	workingValues: Record<string, any>,
	user: any,
	models: any,
	getCb?: any
): Promise<Types.ObjectId[]> {
	const recipients: Types.ObjectId[] = [];

	switch (recipientsConfig.type) {
		case "members": {
			// Get all members with access to current item
			try {
				const scope =
					recipientsConfig.scope ||
					workingValues.scope ||
					workingValues.category;
				const scopeId = workingValues._id || workingValues.scopeId;
				const tenantId = workingValues.tenantId;

				if (!scope || !scopeId || !tenantId) {
					console.warn(
						"[resolveRecipients] Missing required fields for members type",
						{
							scope,
							scopeId,
							tenantId,
						}
					);
					break;
				}

				const memberships = await getScopeMemberships(
					scope,
					scopeId,
					tenantId,
					models
				);

				recipients.push(...memberships.map((m: any) => m.userTenantId));
			} catch (error) {
				console.error(
					"[resolveRecipients] Error fetching members:",
					error
				);
			}
			break;
		}

		case "roles": {
			// Get all users with specific roles in tenant
			try {
				const tenantId = workingValues.tenantId;
				if (!tenantId) {
					console.warn(
						"[resolveRecipients] Missing tenantId for roles type"
					);
					break;
				}

				if (
					!recipientsConfig.roles ||
					recipientsConfig.roles.length === 0
				) {
					console.warn(
						"[resolveRecipients] No roles specified for roles type"
					);
					break;
				}

				const UserTenantModel = models.userTenants;
				if (!UserTenantModel) {
					console.error(
						"[resolveRecipients] UserTenant model not found"
					);
					break;
				}

				// Cast tenantId to ObjectId: worker/pipeline contexts often pass
				// the string form, and Mongoose's implicit cast silently
				// zero-matches when the schema field is ObjectId. Also filter
				// to active memberships so inactive/suspended/invited users
				// don't receive notifications.
				let tenantObjectId: Types.ObjectId;
				try {
					tenantObjectId =
						tenantId instanceof Types.ObjectId
							? tenantId
							: new Types.ObjectId(String(tenantId));
				} catch (castErr) {
					console.error(
						"[resolveRecipients] Invalid tenantId for roles query:",
						tenantId,
						castErr
					);
					break;
				}

				const userTenants = await UserTenantModel.find({
					tenantId: tenantObjectId,
					role: { $in: recipientsConfig.roles },
					status: "active",
				});

				recipients.push(...userTenants.map((ut: any) => ut._id));
			} catch (error) {
				console.error(
					"[resolveRecipients] Error fetching users by roles:",
					error
				);
			}
			break;
		}

		case "specificUsers": {
			// Get user IDs from specific fields
			try {
				if (
					!recipientsConfig.fields ||
					recipientsConfig.fields.length === 0
				) {
					console.warn(
						"[resolveRecipients] No fields specified for specificUsers type"
					);
					break;
				}

				for (const field of recipientsConfig.fields) {
					const result = getByPath(workingValues, field);
					if (result) {
						// Handle both single values and arrays (from wildcard expansion)
						if (Array.isArray(result)) {
							recipients.push(...(result as Types.ObjectId[]));
						} else {
							recipients.push(result as Types.ObjectId);
						}
					}
				}
			} catch (error) {
				console.error(
					"[resolveRecipients] Error fetching specific users:",
					error
				);
			}
			break;
		}

		case "relatedMembers": {
			// Get members from a related item
			try {
				if (
					!recipientsConfig.relationField ||
					!recipientsConfig.scope
				) {
					console.warn(
						"[resolveRecipients] Missing relationField or scope for relatedMembers type"
					);
					break;
				}

				const relationId = getByPath(
					workingValues,
					recipientsConfig.relationField
				);
				if (!relationId) {
					console.warn(
						`[resolveRecipients] No value found for relationField: ${recipientsConfig.relationField}`
					);
					break;
				}

				const tenantId = workingValues.tenantId;
				if (!tenantId) {
					console.warn(
						"[resolveRecipients] Missing tenantId for relatedMembers type"
					);
					break;
				}

				// Resolve scope - support field references like "scope" or literal categories like "projects"
				const scopeCategory = workingValues[recipientsConfig.scope] || recipientsConfig.scope;

				const memberships = await getScopeMemberships(
					scopeCategory,
					relationId,
					tenantId,
					models
				);

				recipients.push(...memberships.map((m: any) => m.userTenantId));
			} catch (error) {
				console.error(
					"[resolveRecipients] Error fetching related members:",
					error
				);
			}
			break;
		}

		case "self": {
			// Target the current user
			if (user?.userTenant?._id) {
				recipients.push(user.userTenant._id as Types.ObjectId);
			} else {
				console.warn(
					"[resolveRecipients] User context not available for self type"
				);
			}
			break;
		}

		default:
			console.warn(
				`[resolveRecipients] Unknown recipients type: ${recipientsConfig.type}`
			);
	}

	// Remove duplicates and filter out falsy values
	const uniqueRecipients = [...new Set(recipients.filter(Boolean))];
	return uniqueRecipients;
}

/**
 * Fetch user display data from userTenants collection
 */
export async function getUserDisplay(
	userId: Types.ObjectId | string,
	models: any
): Promise<{ name?: string; email?: string }> {
	try {
		const UserTenantModel = models.userTenants;
		if (!UserTenantModel) {
			console.error("[getUserDisplay] UserTenant model not found");
			return {};
		}

		const userTenant = await UserTenantModel.findById(userId).select(
			"display"
		);
		if (!userTenant?.display) {
			console.warn(
				`[getUserDisplay] No display data found for user: ${userId}`
			);
			return {};
		}

		return {
			name: userTenant.display.name,
			email: userTenant.display.email,
		};
	} catch (error) {
		console.error(`[getUserDisplay] Error fetching user display data:`, error);
		return {};
	}
}

/**
 * Get user email from userTenant ID
 */
export async function getUserEmail(
	userTenantId: string,
	models: any
): Promise<string | null> {
	try {
		const UserTenant = models.userTenants;
		if (!UserTenant) {
			console.error("[getUserEmail] UserTenant model not found");
			return null;
		}

		const userTenant = await UserTenant.findById(userTenantId)
			.select("display userId")
			.lean();

		if (!userTenant) {
			console.warn(`[getUserEmail] UserTenant not found: ${userTenantId}`);
			return null;
		}

		// Try display.email first, then fall back to userId.email
		if (userTenant.display?.email) {
			return userTenant.display.email;
		}

		// If userId is populated as object
		if (userTenant.userId?.email) {
			return userTenant.userId.email;
		}

		// If userId is just an ID, fetch the user
		if (userTenant.userId) {
			const User = models.User;
			if (User) {
				const user = await User.findById(userTenant.userId)
					.select("email")
					.lean();
				if (user?.email) {
					return user.email;
				}
			}
		}

		console.warn(`[getUserEmail] No email found for userTenant: ${userTenantId}`);
		return null;
	} catch (error) {
		console.error("[getUserEmail] Error getting user email:", error);
		return null;
	}
}
