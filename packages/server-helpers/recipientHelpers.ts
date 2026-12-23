import { Types } from "mongoose";
import type { HookRecipients, IdLike, MembershipModel, MembershipStatus } from "@moix197/helpers";
import { getByPathStrict } from "@moix197/helpers/src/utils";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import { readProperty, readPropertyStrict } from "@moix197/helpers/src/propertyAccess";
import { getScopeMemberships } from "@moix197/helpers/src/membershipOperations";
import type { HookModelRegistry } from "./src/hookEngineTypes";
import type { HookRead } from "./src/tenantPinnedRead";
import { assertModelMethod } from "./src/untypedAccess";

/**
 * Generic recipients configuration (the hook config's `recipients`).
 * Can be used by notifications, emails, or any other feature that needs to target users
 */
export type RecipientsConfig = HookRecipients;

/** `userTenants` model slice: role lookup. */
interface UserTenantFindModel {
	find(filter: Record<string, unknown>): PromiseLike<readonly { _id: IdLike }[]>;
}

/** `userTenants` / `users` model slice: one document by id (`select` / `lean`). */
interface FindByIdModel<TDoc> {
	findById(id: unknown): {
		select(fields: string): PromiseLike<TDoc | null> & { lean(): PromiseLike<TDoc | null> };
	};
}

type UserTenantDisplayDoc = { display?: { name?: string; email?: string } };
type UserTenantEmailDoc = { display?: { email?: string }; userId?: { email?: string } };
type UserEmailDoc = { email?: string };

/**
 * `models.memberships` for getScopeMemberships, with the same failures as
 * the reads it replaces (missing registry, missing model, missing `find`).
 */
function readMembershipsRegistry(models: HookModelRegistry | null | undefined): {
	memberships?: Pick<MembershipModel, "find">;
} {
	const MembershipModel = readPropertyStrict(models, "memberships");
	if (!MembershipModel) return {};
	assertModelMethod<Pick<MembershipModel, "find">>(MembershipModel, "find", "MembershipModel");
	return { memberships: MembershipModel };
}

/**
 * Cast tenantId to ObjectId: worker/pipeline contexts often pass the string
 * form, and Mongoose's implicit cast silently zero-matches when the schema
 * field is ObjectId. Null when it isn't a valid id.
 */
function toTenantObjectId(tenantId: unknown): Types.ObjectId | null {
	if (tenantId instanceof Types.ObjectId) return tenantId;
	const asString = idToString(tenantId);
	return isObjectIdString(asString) ? new Types.ObjectId(asString) : null;
}

/** Candidate userTenant ids read from item fields (wildcards yield arrays); non-ids dropped. */
function readSpecificUserIds(fields: readonly string[], workingValues: Record<string, unknown>): string[] {
	const ids: string[] = [];
	for (const field of fields) {
		const result = getByPathStrict(workingValues, field);
		const values: unknown[] = Array.isArray(result) ? result : [result];
		for (const value of values) {
			const id = idToString(value);
			if (isObjectIdString(id)) ids.push(id);
		}
	}
	return ids;
}

/** Only active memberships receive notifications and emails (invited/paused/banned don't). */
const RECIPIENT_MEMBERSHIP_STATUS: MembershipStatus = "active";

/** The subset of `ids` that are active userTenants of `tenantId` (tenant-scoped lookup). */
async function findTenantUserTenantIds(
	ids: string[],
	tenantId: unknown,
	models: HookModelRegistry | null | undefined
): Promise<IdLike[]> {
	if (ids.length === 0) return [];
	const tenantObjectId = toTenantObjectId(tenantId);
	if (!tenantObjectId) {
		console.warn("[resolveRecipients] Missing or invalid tenantId for specificUsers type");
		return [];
	}
	const UserTenantModel = readPropertyStrict(models, "userTenants");
	if (!UserTenantModel) {
		console.error("[resolveRecipients] UserTenant model not found");
		return [];
	}
	assertModelMethod<UserTenantFindModel>(UserTenantModel, "find", "UserTenantModel");
	const userTenants = await UserTenantModel.find({
		_id: { $in: ids.map((id) => new Types.ObjectId(id)) },
		tenantId: tenantObjectId,
		status: RECIPIENT_MEMBERSHIP_STATUS,
	});
	return userTenants.map((ut) => ut._id);
}

/**
 * Resolve recipient IDs based on recipients configuration
 * Generic function that can be used by notifications, emails, etc.
 */
export async function resolveRecipients(
	recipientsConfig: RecipientsConfig,
	workingValues: Record<string, unknown>,
	user: unknown,
	models: HookModelRegistry | null | undefined,
	getCb?: HookRead
): Promise<IdLike[]> {
	const recipients: IdLike[] = [];
	const recipientsType: string = recipientsConfig.type;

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
					readMembershipsRegistry(models)
				);

				recipients.push(...memberships.map((m) => m.userTenantId));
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

				const UserTenantModel = readPropertyStrict(models, "userTenants");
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

				const roleFilter = {
					tenantId: tenantObjectId,
					role: { $in: recipientsConfig.roles },
					status: "active",
				};
				assertModelMethod<UserTenantFindModel>(UserTenantModel, "find", "UserTenantModel");
				const userTenants = await UserTenantModel.find(roleFilter);

				recipients.push(...userTenants.map((ut) => ut._id));
			} catch (error) {
				console.error(
					"[resolveRecipients] Error fetching users by roles:",
					error
				);
			}
			break;
		}

		case "specificUsers": {
			// Ids come from item values (client-supplied, e.g. comment mentions):
			// keep only memberships of this tenant.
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
				recipients.push(
					...(await findTenantUserTenantIds(
						readSpecificUserIds(recipientsConfig.fields, workingValues),
						workingValues.tenantId,
						models
					))
				);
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

				const relationId = getByPathStrict(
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
					readMembershipsRegistry(models)
				);

				recipients.push(...memberships.map((m) => m.userTenantId));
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
			const selfId = readProperty(readProperty(user, "userTenant"), "_id");
			if (selfId) {
				// Unchecked: the membership id (ObjectId, or string in job payloads) set by the server.
				recipients.push(selfId as Types.ObjectId);
			} else {
				console.warn(
					"[resolveRecipients] User context not available for self type"
				);
			}
			break;
		}

		default:
			console.warn(
				`[resolveRecipients] Unknown recipients type: ${recipientsType}`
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
	userId: IdLike,
	models: HookModelRegistry | null | undefined
): Promise<{ name?: string; email?: string }> {
	try {
		const UserTenantModel = readPropertyStrict(models, "userTenants");
		if (!UserTenantModel) {
			console.error("[getUserDisplay] UserTenant model not found");
			return {};
		}

		assertModelMethod<FindByIdModel<UserTenantDisplayDoc>>(UserTenantModel, "findById", "UserTenantModel");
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
	models: HookModelRegistry | null | undefined
): Promise<string | null> {
	try {
		const UserTenant = readPropertyStrict(models, "userTenants");
		if (!UserTenant) {
			console.error("[getUserEmail] UserTenant model not found");
			return null;
		}

		assertModelMethod<FindByIdModel<UserTenantEmailDoc>>(UserTenant, "findById", "UserTenant");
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
			const User = readPropertyStrict(models, "User");
			if (User) {
				assertModelMethod<FindByIdModel<UserEmailDoc>>(User, "findById", "User");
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
