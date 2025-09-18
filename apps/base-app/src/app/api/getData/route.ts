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
    const { category, data, activeTenantId } = paramsObject;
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

    if (category == "tenants") {
        dataFromDb = await getTenantsForUser(userToken.id);
    } else if (category == "subscriptions") {
        const finalData = JSON.parse(data);

        const userOrOwner =
            finalData?.parent_id == activeTenantId
                ? { ...finalData }
                : { tenantId: activeTenantId };

        dataFromDb = await getDataFromDb({
            category,
            data: userOrOwner,
            models: basicModels,
            select,
        });
    } else {
        dataFromDb = await getDataFromDb({
            category,
            data: {
                tenantId: activeTenantId,
                ...(typeof data === "string" ? JSON.parse(data) : data),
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
