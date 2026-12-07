import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { bulkUpdateDocuments } from "@moix197/db/utils/crud";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { resolveTenantId, getMembershipTenantId, assertBulkUpdateAllowed } from "@moix197/server-helpers";

interface BulkUpdateRequestBody {
    category: string;
    ids: string[];
    data: Record<string, unknown>;
    activeTenant?: { _id?: string };
}

async function bulkUpdateDataRoute(): Promise<any> {
    const ctx = getRequestContext();
    const body = ctx.body as BulkUpdateRequestBody;
    const { userToken, userTenant } = ctx;

    if (!body.ids || !Array.isArray(body.ids) || body.ids.length === 0) {
        throw new UserFacingError({ key: "errors.bulkUpdateIdsRequired", statusCode: 400 });
    }

    const { cfgForCat, validatedValues, model } = resolveContext(body, userToken, userTenant);
    const result = await runBulkUpdateLifecycle({ body, userTenant, validatedValues, model });

    return {
        message: serverT("success.itemsBulkUpdated", { count: result.modifiedCount, category: body.category }),
        modifiedCount: result.modifiedCount,
        matchedCount: result.matchedCount,
    };
}

function resolveContext(body: BulkUpdateRequestBody, userToken: any, userTenant: any) {
    const activeTenantConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
    const cfgForCat = activeTenantConfigs[body.category];
    assertBulkUpdateAllowed(cfgForCat, body.category);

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
        throw new UserFacingError({ key: "errors.modelNotFoundForCategory", args: { category: body.category }, statusCode: 400 });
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

export const POST = apiHandler(
    { POST: bulkUpdateDataRoute },
    {
        auth: {
            action: "update",
            systemRoles: ["owner", "user"],
            permissionsFrom: "body.category",
            tenantIdFrom: (ctx) =>
                (ctx.body as BulkUpdateRequestBody | null)?.activeTenant?._id,
        },
        observability: {
            category: "body.category",
            action: "update",
        },
    },
);
