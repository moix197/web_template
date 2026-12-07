import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { checkIfItemExistsOnDb, addItemsWithTransaction, connectToDatabase } from "@moix197/db/server";
import { getConfigByCategory } from "@/data/config/configs";
import { broadcastRealtimeEvent, isObjectIdString } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { runConfigActions } from "@moix197/helpers/server";
import { requireDeletePermission } from "@moix197/web_auth/src/server/guard";
import {
    resolveTenantId,
    broadcastItemEvent,
    buildScopedItemFilter,
    buildCascadeDeleteFilter,
    getMembershipTenantId,
    type ScopedItemFilter,
    runBeforeDeleteHooks,
} from "@moix197/server-helpers";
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

    // Ids must be plain ObjectId strings: an object here would act as a query operator.
    if (!isObjectIdString(itemId)) {
        throw new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
    }

    const activeTenantConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
    const cfgForCat = activeTenantConfigs[body.category];
    const modelKey = cfgForCat?.data?.model;

    // Pin the lookup and the delete to the caller's membership tenant and data scope.
    const itemFilter = buildScopedItemFilter({
        category: body.category,
        id: itemId,
        cfgForCat,
        userTenant,
        userToken,
    });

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
        activeTenantConfigs, itemId, itemFilter, broadcastCallback,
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
    itemFilter: ScopedItemFilter;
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
                const filter = buildCascadeDeleteFilter(
                    hook.filter,
                    deletedItemData,
                    getMembershipTenantId(userTenant),
                );
                if (!filter) continue;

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

        // Inside the transaction so race-sensitive guards (last active owner) see and lock it.
        await runBeforeDeleteHooks({
            cfgForCat, item: itemToDelete, userToken, userTenant,
            getCb: checkIfItemExistsOnDb as any, models: basicModels, session,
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
