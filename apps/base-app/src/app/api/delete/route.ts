import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { deleteItemFromDb, checkIfItemExistsOnDb } from "@moix197/db";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { broadcastRealtimeEvent } from "@moix197/helpers";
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
    const deletedItemData = { ...itemToDelete.toObject?.() || itemToDelete };

    // Delete the item
    await deleteItemFromDb({
        id: body.id,
        category: body.category,
        models: basicModels,
        modelKey,
    });

    // Broadcast realtime event for deletion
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

    // Run afterDelete hooks after successful deletion
    if (cfgForCat?.afterDelete) {
        await runConfigActions({
            config: cfgForCat.afterDelete,
            values: deletedItemData,
            user: {
                ...userToken,
                userTenant,
            },
            getCb: async () => deletedItemData, // Return deleted item data for hooks
            models: basicModels,
            broadcastCb: broadcastCallback,
        });
    }

    return {
        message: `${body.category} item deleted successfully`,
    };
}

export const POST = apiHandler({ POST: deleteDataRoute });
