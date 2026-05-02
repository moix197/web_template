import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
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
import {
    buildDataScopeFilter,
    parseFiltersAndSort,
    resolveUpcomingConfig,
    roleHasAnyGlobalVisibility,
} from "@moix197/helpers";

// IMPORTANT: getAssignedItems uses the actual data category (not "userTenants") as the
// requireUserWithRole `category` parameter — unlike write routes. Read routes
// do not write to userTenants; they read data scoped by tenantId. See CLAUDE.md §3.
async function resolveAuth(req: Request, params: { category: string; activeTenantId: string }) {
    const { category, activeTenantId } = params;
    return requireUserWithRole({
        req,
        action: "read",
        allowedSystemRoles: ["owner", "user", "viewer"],
        requiredPermissions: [`${category}:read`],
        category: category,
        data: { tenantId: activeTenantId },
        populate: { path: "tenantId" },
    });
}

function resolveContext(
    params: { category: string; filtersParam: string | null },
    userTenant: any,
    userToken: any,
) {
    const { category, filtersParam } = params;

    const activeTenantConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
    const cfgForCat = activeTenantConfigs[category];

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

    const select = [...readAllowed, "_id"].join(" ");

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

    const { filterQuery, sortObject, limit, skip } = parseFiltersAndSort(
        filtersParam,
        resolveUpcomingConfig(cfgForCat, category),
    );

    // Extract memberId from filters — handled separately as membership scope; must not
    // interfere with the DB data filter passed to getDataFromDb
    const memberId = filterQuery.memberId;
    delete filterQuery.memberId;

    return {
        activeTenantConfigs,
        cfgForCat,
        readAllowed,
        select,
        visibilityContext,
        visibilityConfig,
        filterQuery,
        memberId,
        sortObject,
        limit,
        skip,
    };
}

async function getAssignedItemsRoute(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get("category");
    const activeTenantId = searchParams.get("activeTenantId");
    const filtersParam = searchParams.get("filters");

    if (!category || !activeTenantId) {
        throw new UserFacingError("Missing required parameters: category, activeTenantId");
    }

    const { userToken, userTenant } = await resolveAuth(req, { category, activeTenantId });
    const {
        cfgForCat,
        readAllowed,
        select,
        visibilityContext,
        visibilityConfig,
        filterQuery,
        memberId,
        sortObject,
        limit,
        skip,
    } = resolveContext({ category, filtersParam }, userTenant, userToken);

    if (readAllowed.size === 0) {
        return {
            result: {
                message: `No readable fields for ${category}`,
                value: [],
                allowed: false,
            },
        };
    }

    // Determine target user for membership query
    let targetUserId = userTenant._id;

    if (memberId && memberId !== userTenant._id.toString()) {
        const targetMember = await checkIfItemExistsOnDb({
            category: "userTenants",
            data: {
                _id: memberId,
                tenantId: activeTenantId,
            },
            models: basicModels,
        });

        if (!targetMember) {
            throw new UserFacingError("Member not found in this tenant", 404);
        }

        targetUserId = targetMember._id;
    }

    const memberships = await getUserMemberships(
        {
            userTenantId: targetUserId,
            scope: category,
            tenantId: activeTenantId,
        },
        basicModels
    );

    const scopeIds = memberships.map((m) => m.scopeId);

    if (scopeIds.length === 0) {
        return {
            result: {
                message: `No assigned ${category} found`,
                value: [],
            },
        };
    }

    // Apply data-scope enforcement after combining membership filter with user filters
    const queryFilter = buildDataScopeFilter(
        cfgForCat,
        userTenant,
        userToken,
        {
            _id: { $in: scopeIds },
            ...filterQuery,
        }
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
        limit,
        skip,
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
