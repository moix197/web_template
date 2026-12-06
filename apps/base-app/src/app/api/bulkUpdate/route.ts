import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { bulkUpdateDocuments } from "@moix197/db/utils/crud";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { resolveTenantId, getMembershipTenantId } from "@moix197/server-helpers";

interface BulkUpdateRequestBody {
    category: string;
    ids: string[];
    data: Record<string, unknown>;
    activeTenant?: { _id?: string };
}

async function bulkUpdateDataRoute(req: Request): Promise<any> {
    const body = (await req.json()) as BulkUpdateRequestBody;

    if (!body.ids || !Array.isArray(body.ids) || body.ids.length === 0) {
        throw new UserFacingError("Invalid request: 'ids' must be a non-empty array");
    }

    const { userTenant, userToken } = await resolveAuth(req, body);
    const { cfgForCat, validatedValues, model } = resolveContext(body, userToken, userTenant);
    const result = await runBulkUpdateLifecycle({ body, userTenant, validatedValues, model });

    return {
        message: `Successfully updated ${result.modifiedCount} ${body.category} item(s)`,
        modifiedCount: result.modifiedCount,
        matchedCount: result.matchedCount,
    };
}

async function resolveAuth(req: Request, body: BulkUpdateRequestBody) {
    return requireUserWithRole({
        req,
        action: "update",
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`${body.category}:update`],
        category: "userTenants",
        data: { tenantId: body?.activeTenant?._id },
        populate: { path: "tenantId" },
    });
}

function resolveContext(body: BulkUpdateRequestBody, userToken: any, userTenant: any) {
    const activeTenantConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
    const cfgForCat = activeTenantConfigs[body.category];

    const allowed = allowedFieldsForAction(
        cfgForCat,
        "update",
        {
            tenantRole: userTenant?.role,
            systemRole: userToken?.role,
        },
        {
            categoryName: body.category,
            industry: userTenant?.tenantId?.industry,
            tenantRoleKey: userTenant?.role,
        }
    );

    const allDefs = cfgForCat?.forms?.update?.values ?? [];
    const filteredDefs = allDefs.filter((f: any) => allowed.has(f.name));

    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: filteredDefs,
        valueType: "update",
    });

    const modelKey = cfgForCat?.data?.model || body.category;
    const modelsByKey: Partial<
        Record<string, (typeof basicModels)[keyof typeof basicModels]>
    > = basicModels;
    const model = modelsByKey[modelKey];

    if (!model) {
        throw new Error(`Model not found for category: ${body.category}`);
    }

    return { activeTenantConfigs, cfgForCat, validatedValues, model };
}

async function runBulkUpdateLifecycle({
    body,
    userTenant,
    validatedValues,
    model,
}: {
    body: BulkUpdateRequestBody;
    userTenant: any;
    validatedValues: any;
    model: any;
}) {
    const result = await bulkUpdateDocuments(
        model,
        body.ids,
        validatedValues,
        getMembershipTenantId(userTenant),
    );

    const tenantId = resolveTenantId(body.activeTenant, userTenant);
    for (const id of body.ids) {
        await secureBroadcast({
            event: "category:itemUpdated",
            category: body.category,
            itemId: id,
            tenantId,
        });
    }

    return result;
}

export const POST = apiHandler({ POST: bulkUpdateDataRoute });
