import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { addItemToDb } from "@moix197/db";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { runConfigActions, sendWorkspaceInviteEmail } from "@moix197/helpers";
import { generateInviteToken } from "@moix197/helpers/src/utils";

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
    const tenantIdObj = {
        tenantId: body?.activeTenant?._id || body?.data?.tenantId,
    };

    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        allowedTenantRoles: body.category == "tenant" ? [] : ["owner"],
        models: basicModels,
        category: "userTenants",
        data: tenantIdObj,
        secret: process.env.NEXTAUTH_SECRET!,
        populate: {
            path: "tenantId",
        },
    });

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry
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
    });

    const { token, tokenHash } = generateInviteToken();
    finalValues.tokenHash = tokenHash;

    const email = await sendWorkspaceInviteEmail({
        to: finalValues.account,
        workspaceName: userTenant?.tenantId?.name || "Workspace",
        approveUrl: `http://localhost:3000/dashboard/acceptinvite?tenantId=${finalValues.tenantId}&token=${token}`,
    });

    if (!email?.messageId)
        throw new Error("We couldn't send the invitation, please try again");

    const insertedItem = await addItemToDb({
        category: body.category,
        data: finalValues,
        models: basicModels,
    });

    //TODO RETURN TOKEN AND JOIN CLAIM URL
    return {
        message: `New ${body.category} item created successfully`,
        value: insertedItem,
    };
}

export const POST = apiHandler({ POST: create });
