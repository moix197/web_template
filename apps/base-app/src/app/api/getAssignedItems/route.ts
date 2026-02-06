import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { checkIfItemExistsOnDb, getDataFromDb } from "@moix197/db/server";
import { requireUserWithRole } from "@moix197/web_auth";
import { getConfigByCategory } from "@/data/config/configs";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { getUserMemberships } from "@moix197/helpers/src/membershipOperations";
import {
    mergeVisibilityConfig,
    VisibilityContext,
} from "@moix197/helpers/src/visibilitySystem";
import { buildDataScopeFilter, parseFiltersAndSort, roleHasAnyGlobalVisibility } from "@moix197/helpers";

async function getAssignedItemsRoute(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get("category");
    const activeTenantId = searchParams.get("activeTenantId");
    const filtersParam = searchParams.get("filters");

    if (!category || !activeTenantId) {
        throw new Error(
            "Missing required parameters: category, activeTenantId"
        );
    }

    // Parse filters and sorting from URL parameters
    let { filterQuery, sortObject } = parseFiltersAndSort(filtersParam);

    // Extract memberId from filters if provided
    const memberId = filterQuery.memberId;
    // Remove memberId from filterQuery so it doesn't interfere with data filtering
    delete filterQuery.memberId;

    // SECURITY: Same authentication as getData
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        action: "read",
        allowedSystemRoles: ["owner", "user", "viewer"],
        requiredPermissions: [`${category}:read`],
        category: category,
        data: { tenantId: activeTenantId },
        populate: { path: "tenantId" },
    });

    // Get category config
    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry
    );
    const cfgForCat = activeTenantConfigs[category];

    // SECURITY: Field-level permissions (same as getData)
    const readAllowed = allowedFieldsForAction(
        cfgForCat,
        "read",
        {
            tenantRole: userTenant?.role,
            systemRole: userToken?.role,
        },
        {
            categoryName: category,
            industry: userTenant?.tenantId?.industry,
            tenantRoleKey: userTenant?.role,
        }
    );

    // Early return if no fields allowed
    if (readAllowed.size === 0) {
        return {
            result: {
                message: `No readable fields for ${category}`,
                value: [],
                allowed: false,
            },
        };
    }

    const select = [...readAllowed, "_id"].join(" ");

    // Determine target user for membership query
    let targetUserId = userTenant._id; // Default to authenticated user

    if (memberId && memberId !== userTenant._id.toString()) {
        // Validate memberId exists in this tenant
        const targetMember = await checkIfItemExistsOnDb({
            category: "userTenants",
            data: {
                _id: memberId,
                tenantId: activeTenantId,
            },
            models: basicModels,
        });

        if (!targetMember) {
            throw new Error("Member not found in this tenant");
        }

        targetUserId = targetMember._id;
    }

    // Get user's memberships for this category
    const memberships = await getUserMemberships(
        {
            userTenantId: targetUserId,
            scope: category,
            tenantId: activeTenantId,
        },
        basicModels
    );

    // Extract scopeIds (items user has access to)
    const scopeIds = memberships.map((m) => m.scopeId);

    // If no memberships, return empty array
    if (scopeIds.length === 0) {
        return {
            result: {
                message: `No assigned ${category} found`,
                value: [],
            },
        };
    }

    // Prepare visibility filtering (same as getData)
    let visibilityContext: VisibilityContext | undefined;
    let visibilityConfig = undefined;

    if (cfgForCat?.visibility && userTenant?.tenantId) {
        visibilityConfig = mergeVisibilityConfig(cfgForCat.visibility);

        const industry = userTenant?.tenantId?.industry || "system";
        const isTenantOwner = roleHasAnyGlobalVisibility(
            userTenant?.role,
            industry,
            userToken?.role
        );

        visibilityContext = {
            userId: userTenant._id,
            userRole: userTenant?.role || userToken?.role || "user",
            tenantId: userTenant.tenantId._id || userTenant.tenantId,
            isTenantOwner,
            industry,
        };
    }

    // Build query with membership IDs and filters
    let queryFilter: Record<string, any> = {
        _id: { $in: scopeIds }, // Only items with membership
        ...filterQuery, // Apply user filters (already transformed to MongoDB queries)
    };

    // SECURITY: Data scope enforcement (same as getData)
    queryFilter = buildDataScopeFilter(
        cfgForCat,
        userTenant,
        userToken,
        queryFilter
    );

    const modelKey = cfgForCat?.data?.model;
    const dataFromDb = await getDataFromDb({
        category,
        data: {
            tenantId: activeTenantId,
            ...queryFilter,
        },
        models: basicModels,
        select,
        modelKey,
        visibilityContext,
        visibilityConfig,
        sort: sortObject,
    });

    return {
        result: {
            message: `Assigned ${category} retrieved successfully`,
            value: dataFromDb,
            allowed: true,
        },
    };
}

export const GET = apiHandler({ GET: getAssignedItemsRoute });
