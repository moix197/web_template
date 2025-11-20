import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, checkIfItemExistsOnDb } from "@moix197/db";
import { getTenantsForUser } from "@moix197/db/server/crud";
import { requireUserWithRole } from "@moix197/web_auth";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { getConfigByCategory } from "@/data/config/configs";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
    mergeVisibilityConfig,
    VisibilityContext,
} from "@moix197/helpers/src/visibilitySystem";
import { buildDataScopeFilter, parseFiltersAndSort } from "@moix197/helpers";
import { getRoleOptionsForIndustry } from "@/data/roles/utils";
import { filterNestedArrays } from "@moix197/helpers/src/arrayFiltering";

async function getDataRoute(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const paramsObject = Object.fromEntries(searchParams.entries());
    const {
        category,
        data,
        activeTenantId,
        filters,
        parentItemId,
        parentCategory,
    } = paramsObject;
    let dataFromDb;

    if (category == "weddings") {
        console.log("category", category);
        console.log("parentCategory", parentCategory);
    }

    const skippedCategoriesFromTenantRole = [
        "tenants",
        /*"users",
        "userTenants",*/
        //"invites",
    ];

    //const allowedTenantRoles =
    //	category == "tenants" || category == "users" ? [] : ["owner", "user"];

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
    } else if (category == "fileSystem") {
        // FileSystem access is controlled by parent item permissions
        // User must have access to the parent item (e.g., project) to see its files
        const finalData = filters ? JSON.parse(filters) : {};
        const { parentCategory, parentItemId, ...otherFilters } = finalData;

        if (parentCategory && parentItemId) {
            try {
                // Step 1: Check if parent item exists
                const parentItem = await checkIfItemExistsOnDb({
                    category: parentCategory,
                    data: { _id: parentItemId },
                    models: basicModels,
                    skipNotFound: false,
                });

                // Step 2: Check if user has access to parent item
                const hasAccess = await checkUpdatePermission({
                    userId: userTenant._id.toString(),
                    category: parentCategory,
                    itemId: parentItemId,
                    tenantId: userTenant.tenantId._id
                        ? userTenant.tenantId._id.toString()
                        : userTenant.tenantId.toString(),
                    models: basicModels,
                    item: parentItem,
                    userRole: userTenant.role,
                });

                if (!hasAccess) {
                    // No access to parent = no files returned
                    dataFromDb = [];
                } else {
                    // User has access - return files for this parent item
                    const pathPattern = `^${parentCategory}/${parentItemId}/`;
                    dataFromDb = await getDataFromDb({
                        category: "fileSystems",
                        data: {
                            tenantId: activeTenantId,
                            isDirectory: false,
                            $or: [
                                { name: parentItemId },
                                { rootName: parentItemId },
                            ],
                            ...otherFilters,
                        },
                        models: basicModels,
                        select,
                    });
                }
            } catch (error) {
                // Parent item not found or access check failed
                console.error("FileSystem access check error:", error);
                dataFromDb = [];
            }
        } else {
            // No parent validation - use standard filters (for backwards compatibility)
            dataFromDb = await getDataFromDb({
                category: "fileSystem",
                data: {
                    tenantId: activeTenantId,
                    ...(typeof data === "string" ? JSON.parse(data) : data),
                    ...filterQuery,
                },
                models: basicModels,
                select,
            });
        }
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

    // Apply array filtering if configured (for related items with nested arrays)
    // Backend-driven: Looks up arrayFilter from parent category's config (SECURE)
    if (parentItemId && parentCategory && dataFromDb) {
        try {
            // Get parent category's config
            const parentCategoryConfig = activeTenantConfigs[parentCategory];

            // Check if parent config has related items defined
            if (parentCategoryConfig?.forms?.update?.related) {
                // Find the related item config for the requested category
                const relatedConfig =
                    parentCategoryConfig.forms.update.related.find(
                        (rel: any) => rel.name === category
                    );

                // Check if this related item has arrayFilter configured
                if (relatedConfig?.arrayFilter) {
                    // Fetch parent item to get reference data (e.g., task with meta.segmentId)
                    const parentItem = await getDataFromDb({
                        category: parentCategory,
                        data: { _id: parentItemId },
                        models: basicModels,
                    });

                    if (parentItem && parentItem.length > 0) {
                        // Apply array filtering using arrayFilter from CONFIG (not frontend input)
                        dataFromDb = await filterNestedArrays(
                            dataFromDb,
                            relatedConfig.arrayFilter, // ✅ Trusted config, not user input
                            parentItem[0],
                            basicModels
                        );
                    }
                }
            }
        } catch (error) {
            console.error("[getData] Array filtering failed:", error);
            // Continue without filtering on error (fail-safe)
        }
    }

    return {
        result: {
            message: `${paramsObject.category} data retrieved successfully`,
            value: dataFromDb,
        },
    };
}

export const GET = apiHandler({ GET: getDataRoute });
