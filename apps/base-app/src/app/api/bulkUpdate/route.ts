import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { ITEM_WRITE_JSON_MAX_BYTES } from "@/lib/boundedRequestBody";
import { activeTenantIdFromBody } from "@/lib/routeContext";
import { requireCategoryConfig } from "@/lib/requireCategoryConfig";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { getConfigByCategory } from "@/data/config/configs";
import { assertBulkUpdateAllowed, buildCallerVisibility } from "@moix197/server-helpers";
import { basicModels } from "@/data/models/models";
import { MAX_BULK_UPDATE_IDS } from "@moix197/helpers/src/batchProcessing";
import { updateItemForCaller } from "../update/updateItem";

interface BulkUpdateRequestBody {
    category: string;
    ids?: unknown;
    data: Record<string, unknown>;
    activeTenant?: { _id?: string };
}

interface BulkUpdateResponse {
    message: string;
    modifiedCount: number;
    matchedCount: number;
}

/** The list only; each id is checked by `updateItemForCaller`. */
function assertValidIds(ids: unknown): asserts ids is unknown[] {
    if (!Array.isArray(ids) || ids.length === 0) {
        throw new UserFacingError({ key: "errors.bulkUpdateIdsRequired", statusCode: 400 });
    }
    if (ids.length > MAX_BULK_UPDATE_IDS) {
        throw new UserFacingError({
            key: "errors.bulkUpdateTooManyIds",
            args: { max: MAX_BULK_UPDATE_IDS },
            statusCode: 400,
        });
    }
}

// Each id runs the exact /api/update path (scope, visibility, field + membership
// permissions, hooks, access mirroring). Sequential and fail-fast: items before
// a failing one stay updated, each in its own transaction. The caller's read
// visibility depends only on caller + category: built once, not per id.
async function bulkUpdateDataRoute(): Promise<BulkUpdateResponse> {
    const ctx = getRequestContext();
    // Checked by the auth config below: `category` (non-blank string) and
    // `activeTenant._id`. `data` is unchecked here, as in /api/update.
    const body = ctx.body as BulkUpdateRequestBody;
    const requestedIds = body?.ids;
    assertValidIds(requestedIds);
    const cfgForCat = requireCategoryConfig(getConfigByCategory(ctx.userTenant?.tenantId?.industry), body.category);
    assertBulkUpdateAllowed(cfgForCat, body.category);

    const ids = [...new Set(requestedIds)];
    const visibility = await buildCallerVisibility({
        category: body.category,
        cfgForCat,
        userTenant: ctx.userTenant,
        userToken: ctx.userToken,
        models: basicModels,
    });
    for (const id of ids) {
        await updateItemForCaller(
            { category: body.category, id, data: body.data, activeTenant: body.activeTenant },
            ctx.userToken,
            ctx.userTenant,
            visibility,
        );
    }

    return {
        message: serverT("success.itemsBulkUpdated", { count: ids.length, category: body.category }),
        modifiedCount: ids.length,
        matchedCount: ids.length,
    };
}

export const POST = apiHandler(
    { POST: bulkUpdateDataRoute },
    {
        auth: {
            action: "update",
            systemRoles: ["owner", "user"],
            permissionsFrom: "body.category",
            tenantIdFrom: activeTenantIdFromBody,
        },
        bodyParse: { maxBytes: ITEM_WRITE_JSON_MAX_BYTES },
        observability: {
            category: "body.category",
            action: "update",
        },
    },
);
