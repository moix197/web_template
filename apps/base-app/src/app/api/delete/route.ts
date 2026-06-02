import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { checkIfItemExistsOnDb, addItemsWithTransaction, connectToDatabase } from "@moix197/db/server";
import { getConfigByCategory } from "@/data/config/configs";
import { broadcastRealtimeEvent, getByPath } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { runConfigActions } from "@moix197/helpers/server";
import { requireDeletePermission } from "@moix197/web_auth/src/server/guard";
import { resolveTenantId, broadcastItemEvent } from "@moix197/server-helpers";
import { trackDuration } from "@moix197/observability/server";

type DeleteBody = {
    id?: string;
    _id?: string;
    itemId?: string;
    category: string;
    activeTenant?: { _id?: string };
};

async function deleteDataRoute(): Promise<any> {
    const ctx = getRequestContext();
    const body = ctx.body as DeleteBody;
    const { userToken, userTenant } = ctx;

    // Normalize ID field - accept id, _id, or itemId
    const itemId = body.id || body._id || body.itemId;

    if (!itemId) {
        throw new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
    }

    const activeTenantConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
    const cfgForCat = activeTenantConfigs[body.category];
    const modelKey = cfgForCat?.data?.model;

    const webhookTenantId = resolveTenantId(body.activeTenant, userTenant);
    const broadcastCallback = buildHookBroadcastCallback(activeTenantConfigs, webhookTenantId);

    const itemToDelete = await checkIfItemExistsOnDb({
        category: body.category,
        data: { _id: itemId },
        models: basicModels,
        modelKey,
    });

    if (!itemToDelete) {
        throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 404 });
    }

    requireDeletePermission(cfgForCat, {
        categoryName: body.category,
        industry: userTenant?.tenantId?.industry,
        tenantRoleKey: userTenant?.role,
        parentCategory: cfgForCat?.data?.scope === "related" ? itemToDelete?.scope : undefined,
    });

    await runDeleteLifecycle({
        body, userToken, userTenant, cfgForCat,
        activeTenantConfigs, itemId, broadcastCallback,
        itemToDelete, webhookTenantId,
    });

    return { message: `${body.category} item deleted successfully` };
}

// --- File-local helpers ---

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
            filter: { _id: itemId },
            modelKey: cfgForCat?.data?.model,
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

    // Create a session for atomic delete operations
    const { client } = await connectToDatabase() as any;
    const session = client.startSession();

    try {
        session.startTransaction({
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" },
        });

        await addItemsWithTransaction({ operations: dbOperations, models: basicModels, session });

        await session.commitTransaction();
    } catch (error) {
        await session.abortTransaction();
        throw error;
    } finally {
        session.endSession();
    }

    // Side-effects execute AFTER commit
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
                await trackDuration(
                    "runConfigActions:afterDelete",
                    () => runConfigActions({
                        config: [hook],
                        values: deletedItemData,
                        user: { ...userToken, userTenant },
                        getCb: async () => deletedItemData,
                        models: basicModels,
                        broadcastCb: broadcastCallback,
                    }),
                    { meta: { category: body.category, hookType: "afterDelete" } },
                );
            }
        }
    }
}

export const POST = apiHandler(
    { POST: deleteDataRoute },
    {
        auth: {
            action: "delete",
            systemRoles: ["owner", "user"],
            permissionsFrom: "body.category",
            tenantIdFrom: (ctx) =>
                (ctx.body as DeleteBody | null)?.activeTenant?._id,
        },
        observability: {
            category: "body.category",
            action: "delete",
        },
    },
);
