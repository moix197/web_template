// Authorizes a client-supplied `<category>/<itemId>` file-folder target before any
// fileSystem write (createFolder, upload): known config key, ObjectId, tenant-scoped
// item lookup and the same per-item update check /api/update uses.
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import {
    findTenantItem,
    getMembershipTenantId,
} from "@moix197/server-helpers/src/routeHelpers";

export interface ParentAccessDeps {
    getConfigs: (industry: string) => Record<string, any>;
    getDataFromDb: (args: any) => Promise<any>;
    checkUpdatePermission: (args: any) => Promise<boolean>;
    models: any;
}

/** Config for `category` when it is an own key of the tenant's industry configs, else throws. */
export function getParentCategoryConfig(
    category: unknown,
    configs: Record<string, any>,
): any {
    if (typeof category !== "string" || !Object.prototype.hasOwnProperty.call(configs, category)) {
        throw new Error("Invalid parent category");
    }
    return configs[category];
}

/** Loads the parent item in the caller's tenant and checks update access; throws otherwise. */
export async function assertParentItemUpdateAccess(
    {
        category,
        itemId,
        userTenant,
        userId,
    }: { category: unknown; itemId: unknown; userTenant: any; userId?: unknown },
    deps: ParentAccessDeps,
): Promise<any> {
    const industry = userTenant?.tenantId?.industry;
    const categoryConfig = getParentCategoryConfig(category, deps.getConfigs(industry));
    if (!isObjectIdString(itemId)) {
        throw new Error("Invalid parent item");
    }
    const tenantId = getMembershipTenantId(userTenant);
    const item = await findTenantItem({
        category: category as string,
        id: itemId,
        tenantId,
        userId,
        models: deps.models,
        modelKey: categoryConfig?.data?.model,
        getDataFromDb: deps.getDataFromDb,
    });
    if (!item) {
        throw new Error("Parent item not found");
    }
    const hasAccess = await deps.checkUpdatePermission({
        userId: userTenant._id.toString(),
        category,
        itemId,
        tenantId,
        models: deps.models,
        item,
        userRole: userTenant.role,
        industry,
    });
    if (!hasAccess) {
        throw new Error("You don't have access to this item");
    }
    return item;
}
