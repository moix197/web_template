import { Types } from "mongoose";
import { getUsersWithScopeAccess } from "./membershipOperations";
import { roleHasAnyGlobalVisibility } from "./roleHelpers";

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
    industry: string; // Required for registry lookups (e.g., "weddings", "gyms", "system")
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
 * Build MongoDB query for visibility rules (role-based access)
 * Converts visibility config rules into MongoDB query conditions
 */
export function buildVisibilityRulesQuery(
    visibilityConfig: VisibilityConfig,
    context: VisibilityContext
): any {
    // Tenant owner can see everything
    if (context.isTenantOwner) {
        return {};
    }

    const userId =
        typeof context.userId === "string"
            ? new Types.ObjectId(context.userId)
            : context.userId;

    const visibilityConditions: any[] = [];

    // Loop through all visibility rules to find which ones the user can access
    for (const [visibilityName, rule] of Object.entries(
        visibilityConfig.rules
    )) {
        const ruleConditions: any[] = [];

        // Check role-based access
        if (
            rule.allowedRoles?.includes("*") ||
            rule.allowedRoles?.includes(context.userRole)
        ) {
            // User's role grants access to this visibility level
            visibilityConditions.push({ visibility: visibilityName });
            continue; // No need to check other conditions for this visibility
        }

        // Check creator access
        if (rule.allowCreator) {
            ruleConditions.push({ createdBy: userId });
        }

        // Check owner access
        if (rule.allowOwner) {
            ruleConditions.push({ owner: userId });
        }

        // If there are conditions for this visibility level, add them
        if (ruleConditions.length > 0) {
            visibilityConditions.push({
                $and: [{ visibility: visibilityName }, { $or: ruleConditions }],
            });
        }
    }

    // Return combined visibility conditions
    if (visibilityConditions.length === 0) {
        return { visibility: { $in: [] } }; // No accessible visibilities
    }

    return visibilityConditions.length === 1
        ? visibilityConditions[0]
        : { $or: visibilityConditions };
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

    // Access check: user can see items where they have membership
    // Direct fields (assignees, createdBy, owner) are preserved for UI display only
    return {
        $or: [
            { createdBy: userId },
            { owner: userId },
            {
                assignees: {
                    $elemMatch: {
                        subjectId: userId,
                        subjectModel: "UserTenant",
                    },
                },
            },
        ],
    };
}

/**
 * Build visibility query using memberships collection (unified access control)
 * Combines membership-based access with visibility rule-based access
 */
export async function buildMembershipBasedVisibilityQuery(
    context: VisibilityContext,
    category: string,
    models: any,
    visibilityConfig?: VisibilityConfig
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
        const memberships = await models.memberships
            .find({
                userTenantId: userId,
                scope: category,
                tenantId: context.tenantId,
            })
            .distinct("scopeId");

        // Path 1: Membership-based access (existing system)
        const membershipQuery = {
            _id: { $in: memberships },
        };

        // Path 2: Visibility rule-based access (new - role/creator/owner checks)
        const visibilityQuery = visibilityConfig
            ? buildVisibilityRulesQuery(visibilityConfig, context)
            : null;

        // Combine both access paths
        if (visibilityQuery && Object.keys(visibilityQuery).length > 0) {
            return {
                $or: [membershipQuery, visibilityQuery],
            };
        }

        // If no visibility config, fall back to membership-only
        return membershipQuery;
    } catch (error) {
        console.error(
            "Failed to build membership-based visibility query:",
            error
        );
        // Fallback to basic query without membership lookup
        return {
            $or: [
                { createdBy: userId },
                { owner: userId },
                {
                    assignees: {
                        $elemMatch: {
                            subjectId: userId,
                            subjectModel: "UserTenant",
                        },
                    },
                },
            ],
        };
    }
}

/**
 * Build query for items that inherit access from parent items
 * Example: Comments visible if user has membership to parent task/project
 *
 * @param context - Visibility context with user info
 * @param category - Current category (e.g., "comments")
 * @param categoryConfig - Category configuration
 * @param models - Database models registry
 * @returns MongoDB query filter
 */
export async function buildRelatedItemVisibilityQuery(
    context: VisibilityContext,
    category: string,
    categoryConfig: any,
    models: any
): Promise<any> {
    // Owner bypass
    if (context.isTenantOwner) {
        return {};
    }

    const userId =
        typeof context.userId === "string"
            ? new Types.ObjectId(context.userId)
            : context.userId;

    try {
        const Model = models[category];

        // Get all unique parent categories from the "scope" field (convention)
        const uniqueScopes = await Model.distinct("scope", {
            tenantId: context.tenantId,
        });

        if (!uniqueScopes || uniqueScopes.length === 0) {
            return { _id: { $in: [] } };
        }

        const orConditions = [];

        // For each parent category, get user's memberships
        for (const scopeValue of uniqueScopes) {
            const parentMemberships = await models.memberships
                .find({
                    userTenantId: userId,
                    scope: scopeValue,
                    tenantId: context.tenantId,
                })
                .distinct("scopeId");

            if (parentMemberships.length > 0) {
                orConditions.push({
                    scope: scopeValue, // Match parent category
                    scopeId: { $in: parentMemberships }, // Match parent IDs
                });
            }
        }

        return orConditions.length > 0
            ? { $or: orConditions }
            : { _id: { $in: [] } };
    } catch (error) {
        console.error("[buildRelatedItemVisibilityQuery] Error:", error);
        return { _id: { $in: [] } };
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
    const hasBasicAccess = canUserAccessItem(
        visibility,
        visibilityConfig,
        context,
        itemData
    );
    if (hasBasicAccess) {
        return true;
    }

    // Check membership-based access
    try {
        const membership = await models.memberships.findOne({
            userTenantId: context.userId,
            scope: category,
            scopeId: itemData._id,
            tenantId: context.tenantId,
        });

        return !!membership;
    } catch (error) {
        console.error("Failed to check membership access:", error);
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

/**
 * Prepare visibility context and config for a category
 * Creates context if category has EITHER:
 * 1. visibility config (standard visibility rules)
 * 2. scope="related" (inherits from parent items)
 */
export function prepareVisibilityContext(
    categoryConfig: any,
    userTenant: any,
    userToken: any
): {
    visibilityContext: VisibilityContext | undefined;
    visibilityConfig: VisibilityConfig | undefined;
} {
    let visibilityContext: VisibilityContext | undefined;
    let visibilityConfig: VisibilityConfig | undefined;

    // Create visibilityContext if EITHER:
    // 1. Category has visibility config (standard visibility rules)
    // 2. Category has scope="related" (inherits from parent items)
    const needsVisibilityContext =
        categoryConfig?.visibility || categoryConfig?.data?.scope === "related";

    if (needsVisibilityContext && userTenant?.tenantId) {
        // Only merge visibility config if it exists
        if (categoryConfig?.visibility) {
            visibilityConfig = mergeVisibilityConfig(categoryConfig.visibility);
        }

        // Check if user is tenant owner (using registry-based global visibility)
        const industry = userTenant?.tenantId?.industry || "system";
        const isTenantOwner = roleHasAnyGlobalVisibility(
            userTenant?.role,
            industry,
            userToken?.role
        );

        // Create context for both standard and related scope visibility
        visibilityContext = {
            userId: userTenant._id,
            userRole: userTenant?.role || userToken?.role || "user",
            tenantId: userTenant.tenantId._id || userTenant.tenantId,
            isTenantOwner,
            industry,
        };
    }

    return { visibilityContext, visibilityConfig };
}
