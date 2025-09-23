import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db";
import { getTenantsForUser } from "@moix197/db/server/crud";
import { requireUserWithRole } from "@moix197/web_auth";
import { getConfigByCategory } from "@/data/config/configs";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import Tenant from "@/data/models/Tenants.model";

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

    // Parse filters from URL parameters
    let filterQuery = {};
    console.log("🛠️ API getData - Raw filters:", filters);

    if (filters) {
        try {
            const parsedFilters = JSON.parse(filters);
            console.log("📊 Parsed filters:", parsedFilters);

            // Build MongoDB query from filters
            Object.keys(parsedFilters).forEach((key) => {
                const filterValue = parsedFilters[key];
                if (filterValue && filterValue.trim() !== "") {
                    // Use regex for partial string matching (case-insensitive)
                    filterQuery[key] = { $regex: filterValue, $options: "i" };
                }
            });

            console.log("🔍 Generated filterQuery:", filterQuery);
        } catch (e) {
            console.warn("Invalid filters format:", e);
        }
    }

    if (category == "tenants") {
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
        const finalData = JSON.parse(data);

        const userOrOwner =
            finalData?.parent_id == activeTenantId
                ? { ...finalData }
                : { tenantId: activeTenantId };

        dataFromDb = await getDataFromDb({
            category,
            data: { ...userOrOwner, ...filterQuery },
            models: basicModels,
            select,
        });
    } else {
        dataFromDb = await getDataFromDb({
            category,
            data: {
                tenantId: activeTenantId,
                ...(typeof data === "string" ? JSON.parse(data) : data),
                ...filterQuery,
            },
            models: basicModels,
            select,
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
