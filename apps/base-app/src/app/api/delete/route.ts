import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { deleteItemFromDb, checkIfItemExistsOnDb } from "@moix197/db";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { broadcastRealtimeEvent } from "@moix197/helpers";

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

    // Delete the item
    await deleteItemFromDb({
        id: body.id,
        category: body.category,
        models: basicModels,
        modelKey,
    });

    // Broadcast realtime event
    const tenantId =
        body?.activeTenant?._id ||
        userTenant?.tenantId?._id ||
        userTenant?.tenantId?.toString?.();

    console.log("++++++++++++++++++++++++++++++");
    console.log("body", body);
    console.log("++++++++++++++++++++++++++++++");
    await broadcastRealtimeEvent({
        event: "category:itemDeleted",
        category: body.category,
        itemId: body.id,
        tenantId: tenantId || "",
    });

    return {
        message: `${body.category} item deleted successfully`,
    };
}

export const POST = apiHandler({ POST: deleteDataRoute });
