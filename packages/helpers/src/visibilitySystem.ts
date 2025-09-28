import { Types } from "mongoose";
import { getUsersWithScopeAccess } from "./membershipOperations";

export interface VisibilityRule {
    allowedRoles?: string[]; // tenant roles that can access
    allowCreator?: boolean; // creator can access
    allowOwner?: boolean; // item owner can access
    allowAssignees?: boolean; // assignees can access
    allowTenantOwner?: boolean; // tenant owner override (usually true)
}

export interface VisibilityConfig {
    rules: Record<string, VisibilityRule>;
    availableOptions: string[];
    defaultVisibility?: string;
}

export interface VisibilityContext {
    userId: string | Types.ObjectId;
    userRole: string;
    tenantId: string | Types.ObjectId;
    isTenantOwner: boolean;
}

// Default visibility rules - can be overridden by industry configs
export const DEFAULT_VISIBILITY_RULES: Record<string, VisibilityRule> = {
    private: {
        allowedRoles: [],
        allowCreator: true,
        allowOwner: true, // this allowOner refers to the owner of the item (there may be a field in the db collection named "owner")
        allowAssignees: true,
        allowTenantOwner: true,
    },
    public: {
        allowedRoles: ["*"], // Special marker for "all roles with read permission"
        allowCreator: true,
        allowOwner: true, // this allowOner refers to the owner of the item (there may be a field in the db collection named "owner")
        allowAssignees: true,
        allowTenantOwner: true,
    },
    hidden: {
        allowedRoles: [],
        allowCreator: false,
        allowOwner: false, // this allowOner refers to the owner of the item (there may be a field in the db collection named "owner")
        allowAssignees: false,
        allowTenantOwner: true, // Only tenant owner can see hidden items
    },
    only_admins: {
        allowedRoles: ["admin", "owner"],
        allowCreator: false,
        allowOwner: false, // this allowOner refers to the owner of the item (there may be a field in the db collection named "owner")
        allowAssignees: false,
        allowTenantOwner: true,
    },
};

export const DEFAULT_VISIBILITY_CONFIG: VisibilityConfig = {
    rules: DEFAULT_VISIBILITY_RULES,
    availableOptions: ["private", "public", "hidden", "only_admins"],
    defaultVisibility: "private",
};

/**
 * Merge industry-specific visibility config with defaults
 */
export function mergeVisibilityConfig(
    industryConfig?: Partial<VisibilityConfig>
): VisibilityConfig {
    if (!industryConfig) {
        return DEFAULT_VISIBILITY_CONFIG;
    }

    const mergedRules = {
        ...DEFAULT_VISIBILITY_RULES,
        ...industryConfig.rules,
    };

    return {
        rules: mergedRules,
        availableOptions:
            industryConfig.availableOptions ||
            DEFAULT_VISIBILITY_CONFIG.availableOptions,
        defaultVisibility:
            industryConfig.defaultVisibility ||
            DEFAULT_VISIBILITY_CONFIG.defaultVisibility,
    };
}

/**
 * Build MongoDB query for visibility filtering using memberships
 * Now uses the memberships collection for access control
 */
export function buildVisibilityQuery(
    visibilityConfig: VisibilityConfig,
    context: VisibilityContext,
    category: string
): any {
    // Tenant owner can see everything
    if (context.isTenantOwner) {
        return {};
    }

    const userId =
        typeof context.userId === "string"
            ? new Types.ObjectId(context.userId)
            : context.userId;

    // Access check: user can see items where they are:
    // - creator, owner, or direct assignee (no more mirrored fields needed)
    // - OR have membership for this specific item (handled by membership lookup)
    return {
        $or: [
            { createdBy: userId },
            { owner: userId },
            {
                assignees: {
                    $elemMatch: {
                        subjectId: userId,
                        subjectModel: "UserTenant"
                    }
                }
            }
        ]
    };
}

/**
 * Build visibility query using memberships collection (more efficient for large datasets)
 * This replaces the complex mirrored field checking with a simple membership lookup
 */
export async function buildMembershipBasedVisibilityQuery(
    context: VisibilityContext,
    category: string,
    models: any
): Promise<any> {
    // Tenant owner can see everything
    if (context.isTenantOwner) {
        return {};
    }

    const userId =
        typeof context.userId === "string"
            ? new Types.ObjectId(context.userId)
            : context.userId;

    try {
        // Get all item IDs this user has membership for in this category
        const memberships = await models.memberships.find({
            userId: userId,
            scope: category,
            tenantId: context.tenantId
        }).distinct('scopeId');

        // Return query that matches:
        // 1. Direct access (creator, owner, assignee)
        // 2. OR membership-based access
        return {
            $or: [
                { createdBy: userId },
                { owner: userId },
                {
                    assignees: {
                        $elemMatch: {
                            subjectId: userId,
                            subjectModel: "UserTenant"
                        }
                    }
                },
                { _id: { $in: memberships } } // Items with membership access
            ]
        };
    } catch (error) {
        console.error('Failed to build membership-based visibility query:', error);
        // Fallback to basic query without membership lookup
        return {
            $or: [
                { createdBy: userId },
                { owner: userId },
                {
                    assignees: {
                        $elemMatch: {
                            subjectId: userId,
                            subjectModel: "UserTenant"
                        }
                    }
                }
            ]
        };
    }
}

/**
 * Check if a user can access an item with specific visibility
 * Simplified since membership checking is now handled by queries
 */
export function canUserAccessItem(
    visibility: string,
    visibilityConfig: VisibilityConfig,
    context: VisibilityContext,
    itemData: {
        createdBy?: Types.ObjectId | string;
        owner?: Types.ObjectId | string;
        assignees?: Array<{
            subjectId: Types.ObjectId | string;
            subjectModel: string;
        }>;
    }
): boolean {
    // Tenant owner can access everything
    if (context.isTenantOwner) {
        return true;
    }

    const rule = visibilityConfig.rules[visibility];
    if (!rule) {
        return false; // Unknown visibility level
    }

    const userId = context.userId.toString();

    // Check role-based access
    if (
        rule.allowedRoles?.includes("*") ||
        rule.allowedRoles?.includes(context.userRole)
    ) {
        return true;
    }

    // Check creator access
    if (rule.allowCreator && itemData.createdBy?.toString() === userId) {
        return true;
    }

    // Check owner access
    if (rule.allowOwner && itemData.owner?.toString() === userId) {
        return true;
    }

    // Check assignees access
    if (rule.allowAssignees && itemData.assignees) {
        const isAssignee = itemData.assignees.some(
            (assignee) =>
                assignee.subjectModel === "UserTenant" &&
                assignee.subjectId.toString() === userId
        );
        if (isAssignee) {
            return true;
        }
    }

    return false;
}

/**
 * Check if a user can access an item using membership-based access control
 */
export async function canUserAccessItemWithMembership(
    visibility: string,
    visibilityConfig: VisibilityConfig,
    context: VisibilityContext,
    itemData: {
        _id: Types.ObjectId | string;
        createdBy?: Types.ObjectId | string;
        owner?: Types.ObjectId | string;
        assignees?: Array<{
            subjectId: Types.ObjectId | string;
            subjectModel: string;
        }>;
    },
    category: string,
    models: any
): Promise<boolean> {
    // First check the basic access rules
    const hasBasicAccess = canUserAccessItem(visibility, visibilityConfig, context, itemData);
    if (hasBasicAccess) {
        return true;
    }

    // Check membership-based access
    try {
        const membership = await models.memberships.findOne({
            userId: context.userId,
            scope: category,
            scopeId: itemData._id,
            tenantId: context.tenantId
        });

        return !!membership;
    } catch (error) {
        console.error('Failed to check membership access:', error);
        return false;
    }
}

/**
 * Get available visibility options for an industry
 */
export function getVisibilityOptions(
    industryConfig?: Partial<VisibilityConfig>
): string[] {
    const config = mergeVisibilityConfig(industryConfig);
    return config.availableOptions;
}

/**
 * Get default visibility for an industry
 */
export function getDefaultVisibility(
    industryConfig?: Partial<VisibilityConfig>
): string {
    const config = mergeVisibilityConfig(industryConfig);
    return config.defaultVisibility || "private";
}
