import { Types } from "mongoose";
import { getByPath } from "./utils";
import { getScopeMemberships } from "./membershipOperations";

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
 * Resolve recipient IDs based on recipients configuration
 */
export async function resolveNotificationRecipients(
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
                const scope = recipientsConfig.scope || workingValues.scope || workingValues.category;
                const scopeId = workingValues._id || workingValues.scopeId;
                const tenantId = workingValues.tenantId;

                if (!scope || !scopeId || !tenantId) {
                    console.warn("[resolveNotificationRecipients] Missing required fields for members type", {
                        scope,
                        scopeId,
                        tenantId,
                    });
                    break;
                }

                const memberships = await getScopeMemberships(
                    scope,
                    scopeId,
                    tenantId,
                    models
                );

                recipients.push(...memberships.map((m: any) => m.userId));
            } catch (error) {
                console.error("[resolveNotificationRecipients] Error fetching members:", error);
            }
            break;
        }

        case "roles": {
            // Get all users with specific roles in tenant
            try {
                const tenantId = workingValues.tenantId;
                if (!tenantId) {
                    console.warn("[resolveNotificationRecipients] Missing tenantId for roles type");
                    break;
                }

                if (!recipientsConfig.roles || recipientsConfig.roles.length === 0) {
                    console.warn("[resolveNotificationRecipients] No roles specified for roles type");
                    break;
                }

                const UserTenantModel = models.userTenants;
                if (!UserTenantModel) {
                    console.error("[resolveNotificationRecipients] UserTenant model not found");
                    break;
                }

                const userTenants = await UserTenantModel.find({
                    tenantId: tenantId,
                    role: { $in: recipientsConfig.roles },
                });

                recipients.push(...userTenants.map((ut: any) => ut._id));
            } catch (error) {
                console.error("[resolveNotificationRecipients] Error fetching users by roles:", error);
            }
            break;
        }

        case "specificUsers": {
            // Get user IDs from specific fields
            try {
                if (!recipientsConfig.fields || recipientsConfig.fields.length === 0) {
                    console.warn("[resolveNotificationRecipients] No fields specified for specificUsers type");
                    break;
                }

                for (const field of recipientsConfig.fields) {
                    const userId = getByPath(workingValues, field);
                    if (userId) {
                        recipients.push(userId as Types.ObjectId);
                    }
                }
            } catch (error) {
                console.error("[resolveNotificationRecipients] Error fetching specific users:", error);
            }
            break;
        }

        case "relatedMembers": {
            // Get members from a related item
            try {
                if (!recipientsConfig.relationField || !recipientsConfig.scope) {
                    console.warn("[resolveNotificationRecipients] Missing relationField or scope for relatedMembers type");
                    break;
                }

                const relationId = getByPath(workingValues, recipientsConfig.relationField);
                if (!relationId) {
                    console.warn(`[resolveNotificationRecipients] No value found for relationField: ${recipientsConfig.relationField}`);
                    break;
                }

                const tenantId = workingValues.tenantId;
                if (!tenantId) {
                    console.warn("[resolveNotificationRecipients] Missing tenantId for relatedMembers type");
                    break;
                }

                const memberships = await getScopeMemberships(
                    recipientsConfig.scope,
                    relationId,
                    tenantId,
                    models
                );

                recipients.push(...memberships.map((m: any) => m.userId));
            } catch (error) {
                console.error("[resolveNotificationRecipients] Error fetching related members:", error);
            }
            break;
        }

        case "self": {
            // Notify the current user
            if (user?.userTenant?._id) {
                recipients.push(user.userTenant._id as Types.ObjectId);
            } else {
                console.warn("[resolveNotificationRecipients] User context not available for self type");
            }
            break;
        }

        default:
            console.warn(`[resolveNotificationRecipients] Unknown recipients type: ${recipientsConfig.type}`);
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

        const userTenant = await UserTenantModel.findById(userId).select("display");
        if (!userTenant?.display) {
            console.warn(`[getUserDisplay] No display data found for user: ${userId}`);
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
