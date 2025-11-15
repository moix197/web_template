import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import {
    deleteItemFromDb,
    checkIfItemExistsOnDb,
    addItemsWithTransaction,
} from "@moix197/db";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { broadcastRealtimeEvent, getByPath } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { runConfigActions } from "@moix197/helpers/src/addValuesFromConfig";

async function deleteDataRoute(req: Request): Promise<any> {
    const body = await req.json();

    // Authentication & Authorization
    const { userTenant, userToken } = await requireUserWithRole({
        req,
        action: "delete",
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`${body.category}:delete`],
        category: "userTenants",
        data: { tenantId: body?.activeTenant?._id },
        populate: {
            path: "tenantId",
        },
    });

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry
    );
    const cfgForCat = activeTenantConfigs[body.category];
    const modelKey = cfgForCat?.data?.model;

    // Get tenant ID for webhook broadcasting
    const webhookTenantId =
        body?.activeTenant?._id ||
        userTenant?.tenantId?._id ||
        userTenant?.tenantId?.toString?.();

    // Broadcast callback for hook-created items
    const broadcastCallback = async (args: {
        category: string;
        itemId: string;
        item: any;
        tenantId: string;
    }) => {
        // Use secure broadcast for hook-created items
        const hookCategoryConfig = activeTenantConfigs[args.category];
        const scopeField = hookCategoryConfig?.data?.scopeField;

        // If category has scopeField (user-scoped), broadcast to single user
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
            // Use secure broadcast for tenant-wide items (notification only)
            await secureBroadcast({
                event: "category:itemCreated",
                category: args.category,
                itemId: args.itemId,
                tenantId: args.tenantId || webhookTenantId || "",
            });
        }
    };

    // Verify item exists and user has access
    const itemToDelete = await checkIfItemExistsOnDb({
        category: body.category,
        data: { _id: body.id },
        models: basicModels,
        modelKey,
    });

    if (!itemToDelete) {
        throw new Error(`${body.category} item not found`);
    }

    // Store item data before deletion (needed for afterDelete hooks)
    const deletedItemData = {
        ...itemToDelete.toObject?.(),
        ...itemToDelete,
    };

    // Build database operations array
    const dbOperations = [];

    // Add main delete operation
    dbOperations.push({
        type: "delete" as const,
        category: body.category,
        filter: { _id: body.id },
        modelKey,
    });

    // Add hook delete operations if afterDelete exists
    if (cfgForCat?.afterDelete) {
        for (const hook of cfgForCat.afterDelete) {
            if (hook.type === "deleteItem") {
                // Resolve filter with same logic as runConfigActions
                const filter = hook.filter
                    ? Object.fromEntries(
                          Object.entries(hook.filter).map(([key, value]) => {
                              // If it's a string and starts with "_", it's a field reference
                              if (
                                  typeof value === "string" &&
                                  value.startsWith("_")
                              ) {
                                  return [
                                      key,
                                      getByPath(
                                          deletedItemData,
                                          value.substring(1)
                                      ),
                                  ];
                              }
                              // If it's a string and exists as a field in deletedItemData, resolve it
                              if (
                                  typeof value === "string" &&
                                  deletedItemData[value] !== undefined
                              ) {
                                  return [
                                      key,
                                      getByPath(deletedItemData, value),
                                  ];
                              }
                              // Otherwise, it's a static value - use as-is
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

    // Execute all deletions in a single transaction
    const results = await addItemsWithTransaction({
        operations: dbOperations,
        models: basicModels,
    });

    console.log("[Delete] Transaction completed:", results);

    // Broadcast realtime event for deletion (only if transaction succeeded)
    const tenantId =
        body?.activeTenant?._id ||
        userTenant?.tenantId?._id ||
        userTenant?.tenantId?.toString?.();

    // Check if category has user-scoped broadcast
    const scopeField = cfgForCat?.data?.scopeField;

    // If category has scopeField (user-scoped), broadcast to single user
    if (scopeField && deletedItemData?.[scopeField]) {
        await broadcastRealtimeEvent({
            event: "category:itemDeleted",
            category: body.category,
            itemId: body.id,
            tenantId: tenantId || "",
            targetUserTenantId: deletedItemData[scopeField],
        });
    } else {
        // Use secure broadcast for tenant-wide items (notification only)
        await secureBroadcast({
            event: "category:itemDeleted",
            category: body.category,
            itemId: body.id,
            tenantId: tenantId || "",
        });
    }

    // Run non-delete hooks (like broadcastRefetch) after transaction
    if (cfgForCat?.afterDelete) {
        for (const hook of cfgForCat.afterDelete) {
            if (hook.type === "broadcastRefetch") {
                // Handle broadcastRefetch hook
                await runConfigActions({
                    config: [hook],
                    values: deletedItemData,
                    user: {
                        ...userToken,
                        userTenant,
                    },
                    getCb: async () => deletedItemData,
                    models: basicModels,
                    broadcastCb: broadcastCallback,
                });
            }
        }
    }

    return {
        message: `${body.category} item deleted successfully`,
    };
}

export const POST = apiHandler({ POST: deleteDataRoute });
