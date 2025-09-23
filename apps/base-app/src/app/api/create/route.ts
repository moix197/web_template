import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { addItemToDb } from "@moix197/db";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { runConfigActions } from "@moix197/helpers";
import { checkIfItemExistsOnDb } from "@moix197/db/server/crud";

interface CreateRequestBody {
    category: string;
    data: Record<string, unknown>;
}

interface CreateResponse {
    err?: boolean;
    message: string;
    value: {
        _id?: string;
        [key: string]: unknown;
    };
}

async function create(req: Request): Promise<CreateResponse> {
    const body = (await req.json()) as CreateRequestBody;
    const tenantIdObj: { tenantId?: string } = {};

    const skippedCategories = ["tenants", "users", "userTenants"];

    const activeTenantId = body?.activeTenant?._id ?? body?.data?.tenantId;
    if (activeTenantId) {
        tenantIdObj.tenantId = activeTenantId;
    }

    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user", "viewer"],
        requiredPermissions:
            body?.category == "tenants" ? [] : [`${body?.category}:create`],
        models: basicModels,
        action: "create",
        category: "userTenants",
        data: { ...tenantIdObj },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: {
            path: "tenantId",
        },
    });

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry || null
    );

    const tenantId =
        body.category !== "tenants" && body.category !== "usertenants"
            ? tenantIdObj
            : {};

    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: activeTenantConfigs[body?.category]?.forms["new"],
    });

    const finalValues = await runConfigActions({
        config: activeTenantConfigs[body?.category]?.beforeNew,
        values: { ...validatedValues, ...tenantId },
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        getCb: checkIfItemExistsOnDb,
        models: basicModels,
    });

    const insertedItem = await addItemToDb({
        category: body.category,
        data: finalValues,
        models: basicModels,
    });

    await runConfigActions({
        config: activeTenantConfigs[body?.category]?.afterNew,
        values: insertedItem,
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        cb: addItemToDb,
        getCb: checkIfItemExistsOnDb,
        models: basicModels,
    });

    return {
        message: `New ${body.category} item created successfully`,
        value: finalValues,
    };
}

export const POST = apiHandler({ POST: create });
