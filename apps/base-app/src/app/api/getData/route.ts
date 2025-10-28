import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db";
import { getTenantsForUser } from "@moix197/db/server/crud";
import { requireUserWithRole } from "@moix197/web_auth";
import { getConfigByCategory } from "@/data/config/configs";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
    mergeVisibilityConfig,
    VisibilityContext,
} from "@moix197/helpers/src/visibilitySystem";
import { buildDataScopeFilter, parseFiltersAndSort } from "@moix197/helpers";
import { getRoleOptionsForIndustry } from "@/data/roles/utils";

async function getDataRoute(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const paramsObject = Object.fromEntries(searchParams.entries());
    const { category, data, activeTenantId, filters } = paramsObject;
    let dataFromDb;

    const skippedCategoriesFromTenantRole = [
        "tenants",
        /*"users",
        "userTenants",*/
        //"invites",
    ];

    //const allowedTenantRoles =
    //	category == "tenants" || category == "users" ? [] : ["owner", "user"];

    console.log("category", category);
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        action: "read",
        allowedSystemRoles: ["owner", "user", "viewer"],
        requiredPermissions: skippedCategoriesFromTenantRole.includes(category)
            ? []
            : [`${category}:read`],
        category: category,
        data: { tenantId: activeTenantId },
        populate: {
            path: "tenantId",
        },
    });

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry
    );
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

    // Prepare visibility filtering
    let visibilityContext: VisibilityContext | undefined;
    let visibilityConfig = undefined;

    // Check if category supports visibility and user has appropriate context
    const categoryConfig = cfgForCat;
    if (categoryConfig?.visibility && userTenant?.tenantId) {
        visibilityConfig = mergeVisibilityConfig(categoryConfig.visibility);

        // Check if user is tenant owner
        const isTenantOwner =
            userTenant?.role === "owner" || userToken?.role === "owner";

        visibilityContext = {
            userId: userTenant._id,
            userRole: userTenant?.role || userToken?.role || "user",
            tenantId: userTenant.tenantId._id || userTenant.tenantId,
            isTenantOwner,
        };
    }

    // Parse filters and sorting from URL parameters
    let { filterQuery, sortObject } = parseFiltersAndSort(filters);

    // ============================================
    // Layer 5: Data Scope Enforcement
    // ============================================
    // Apply user-scoped filtering for categories that store user-specific data
    // This runs AFTER frontend filters are parsed but BEFORE building the query
    // Owner/admin bypass this restriction automatically
    filterQuery = buildDataScopeFilter(
        cfgForCat, // Category config (contains scope field)
        userTenant, // Current user context
        userToken, // User auth token
        filterQuery // Frontend filters (potentially malicious)
    );

    if (category == "roles") {
        // Return role options for the user's tenant industry

        dataFromDb = getRoleOptionsForIndustry(userTenant?.tenantId?.industry);
    } else if (category == "tenants") {
        dataFromDb = await getTenantsForUser(userToken.id);
        // Apply filters to tenants result if needed
        /*if (Object.keys(filterQuery).length > 0) {
            dataFromDb = dataFromDb.filter((item) => {
                return Object.keys(filterQuery).every((key) => {
                    const regex = new RegExp(
                        filterQuery[key].$regex,
                        filterQuery[key].$options
                    );
                    return regex.test(item[key] || "");
                });
            });
        }*/
    } else if (category == "subscriptions") {
        const finalData = JSON.parse(filters);

        const userOrOwner =
            finalData?.parent_id == activeTenantId
                ? { ...finalData }
                : { tenantId: activeTenantId };

        const modelKey = cfgForCat?.data?.model;
        dataFromDb = await getDataFromDb({
            category,
            data: { ...userOrOwner, ...filterQuery },
            models: basicModels,
            select,
            modelKey,
            visibilityContext,
            visibilityConfig,
            sort: sortObject,
        });
    } else if (category == "checkoutSessions") {
        const finalData = JSON.parse(filters);

        const userOrOwner =
            finalData?.billToId == activeTenantId
                ? { ...finalData }
                : { tenantId: activeTenantId };

        const modelKey = cfgForCat?.data?.model;
        dataFromDb = await getDataFromDb({
            category,
            data: { ...userOrOwner, ...filterQuery },
            models: basicModels,
            select,
            modelKey,
            visibilityContext,
            visibilityConfig,
            sort: sortObject,
        });
    } else {
        const modelKey = cfgForCat?.data?.model;
        dataFromDb = await getDataFromDb({
            category,
            data: {
                tenantId: activeTenantId,
                ...(typeof data === "string" ? JSON.parse(data) : data),
                ...filterQuery,
            },
            models: basicModels,
            select,
            modelKey,
            visibilityContext,
            visibilityConfig,
            sort: sortObject,
        });
    }

    return {
        result: {
            message: `${paramsObject.category} data retrieved successfully`,
            value: dataFromDb,
        },
    };
}

export const GET = apiHandler({ GET: getDataRoute });
