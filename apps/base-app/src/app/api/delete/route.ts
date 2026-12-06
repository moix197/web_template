import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
import { basicModels } from "@/data/models/models";
import { checkIfItemExistsOnDb, addItemsWithTransaction } from "@moix197/db/server";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { broadcastRealtimeEvent, getByPath } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { runConfigActions } from "@moix197/helpers/server";
import { requireDeletePermission } from "@moix197/web_auth/src/server/guard";
import {
    resolveTenantId,
    broadcastItemEvent,
    buildTenantItemFilter,
    getMembershipTenantId,
} from "@moix197/server-helpers";
import { isObjectIdString } from "@moix197/helpers";

type DeleteBody = {
    id?: string;
    _id?: string;
    itemId?: string;
    category: string;
    activeTenant?: { _id?: string };
};

async function deleteDataRoute(req: Request): Promise<any> {
    const body = (await req.json()) as DeleteBody;

    // Normalize ID field - accept id, _id, or itemId
    const itemId = body.id || body._id || body.itemId;

    if (!isObjectIdString(itemId)) {
        throw new UserFacingError("A valid item ID is required (provide id, _id, or itemId)");
    }

    const { userTenant, userToken } = await resolveAuth(req, body);
    const itemFilter = buildTenantItemFilter({
        category: body.category,
        id: itemId,
        tenantId: getMembershipTenantId(userTenant),
        userId: userToken?.id,
    });

    const activeTenantConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
    const cfgForCat = activeTenantConfigs[body.category];
    const modelKey = cfgForCat?.data?.model;

    const webhookTenantId = resolveTenantId(body.activeTenant, userTenant);
    const broadcastCallback = buildHookBroadcastCallback(activeTenantConfigs, webhookTenantId);

    const itemToDelete = await checkIfItemExistsOnDb({
        category: body.category,
        data: { ...itemFilter },
        models: basicModels,
        modelKey,
        skipNotFound: true,
    });

    if (!itemToDelete) {
        throw new UserFacingError(`${body.category} item not found`, 404);
    }

    requireDeletePermission(cfgForCat, {
        categoryName: body.category,
        industry: userTenant?.tenantId?.industry,
        tenantRoleKey: userTenant?.role,
        parentCategory: cfgForCat?.data?.scope === "related" ? itemToDelete?.scope : undefined,
    });

    await runDeleteLifecycle({
        body, userToken, userTenant, cfgForCat,
        activeTenantConfigs, itemId, itemFilter, broadcastCallback,
        itemToDelete, webhookTenantId,
    });

    return { message: `${body.category} item deleted successfully` };
}

// --- File-local helpers ---

async function resolveAuth(req: Request, body: DeleteBody) {
    return requireUserWithRole({
        req,
        action: "delete",
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`${body.category}:delete`],
        category: "userTenants",
        data: { tenantId: body?.activeTenant?._id },
        populate: { path: "tenantId" },
    });
}

function buildHookBroadcastCallback(activeTenantConfigs: any, webhookTenantId: string) {
    return async (args: {
        category: string;
        itemId: string;
        item: any;
        tenantId: string;
    }) => {
        const hookCategoryConfig = activeTenantConfigs[args.category];
        const scopeField = hookCategoryConfig?.data?.scopeField;

        if (scopeField && args.item?.[scopeField]) {
            await broadcastRealtimeEvent({
                event: "category:itemCreated",
                category: args.category,
                itemId: args.itemId,
                item: args.item,
                tenantId: args.tenantId || webhookTenantId || "",
                targetUserTenantId: args.item[scopeField],
            });
        } else {
            await secureBroadcast({
                event: "category:itemCreated",
                category: args.category,
                itemId: args.itemId,
                tenantId: args.tenantId || webhookTenantId || "",
            });
        }
    };
}

async function runDeleteLifecycle({
    body,
    userToken,
    userTenant,
    cfgForCat,
    activeTenantConfigs,
    itemId,
    itemFilter,
    broadcastCallback,
    itemToDelete,
    webhookTenantId,
}: {
    body: DeleteBody;
    userToken: any;
    userTenant: any;
    cfgForCat: any;
    activeTenantConfigs: any;
    itemId: string;
    itemFilter: { _id: string; tenantId?: string };
    broadcastCallback: any;
    itemToDelete: any;
    webhookTenantId: string;
}) {
    const deletedItemData = {
        ...itemToDelete.toObject?.(),
        ...itemToDelete,
    };

    const dbOperations: any[] = [
        {
            type: "delete" as const,
            category: body.category,
            filter: { ...itemFilter },
            modelKey: cfgForCat?.data?.model,
            single: true,
        },
    ];

    if (cfgForCat?.afterDelete) {
        for (const hook of cfgForCat.afterDelete) {
            if (hook.type === "deleteItem") {
                const filter = hook.filter
                    ? Object.fromEntries(
                          Object.entries(hook.filter).map(([key, value]) => {
                              if (
                                  typeof value === "string" &&
                                  deletedItemData[value] !== undefined
                              ) {
                                  return [key, getByPath(deletedItemData, value)];
                              }
                              return [key, value];
                          })
                      )
                    : {};

                dbOperations.push({
                    type: "delete" as const,
                    category: hook.category,
                    filter,
                    modelKey: hook.modelKey || hook.category,
                });
            }
        }
    }

    await addItemsWithTransaction({ operations: dbOperations, models: basicModels });

    await broadcastItemEvent({
        event: "category:itemDeleted",
        category: body.category,
        itemId,
        tenantId: webhookTenantId,
        cfgForCat,
        item: deletedItemData,
    });

    if (cfgForCat?.afterDelete) {
        for (const hook of cfgForCat.afterDelete) {
            if (hook.type === "broadcastRefetch") {
                await runConfigActions({
                    config: [hook],
                    values: deletedItemData,
                    user: { ...userToken, userTenant },
                    getCb: async () => deletedItemData,
                    models: basicModels,
                    broadcastCb: broadcastCallback,
                });
            }
        }
    }
}

export const POST = apiHandler({ POST: deleteDataRoute });
