// Authorizes a client-supplied `<category>/<itemId>` file-folder target before any
// fileSystem write (createFolder, upload): known config key, ObjectId, tenant-scoped
// item lookup and the same per-item update check /api/update uses.
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import type { DataRecord } from "@moix197/helpers";
import type { VisibilityReadModels } from "@moix197/db/server";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import {
    findTenantItem,
    getMembershipTenantId,
} from "@moix197/server-helpers/src/routeHelpers";
import type { TenantItemRead } from "@moix197/server-helpers/src/routeHelpers";
import type { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";

/** The slice of a category config read here (`data.model` picks the model key). */
export interface ParentCategoryConfig {
    readonly data?: { readonly model?: string; readonly [key: string]: unknown };
}

/** Registry key -> config, as `getConfigByCategory(industry)` returns it. */
export type ParentCategoryConfigMap<TConfig = ParentCategoryConfig> = Readonly<Partial<Record<string, TConfig>>>;

export interface ParentAccessDeps {
    getConfigs: (industry: string) => ParentCategoryConfigMap;
    getDataFromDb: TenantItemRead<DataRecord>;
    checkUpdatePermission: typeof checkUpdatePermission;
    /** Read by the item lookup and by the membership-based update check. */
    models: VisibilityReadModels;
}

/** Throws unless `category` is an own key of `configs`. */
function assertOwnConfigKey(category: unknown, configs: object): asserts category is string {
    if (typeof category !== "string" || !Object.prototype.hasOwnProperty.call(configs, category)) {
        throw new Error("Invalid parent category");
    }
}

/** Config for `category` when it is an own key of the tenant's industry configs, else throws. */
export function getParentCategoryConfig<TConfig>(
    category: unknown,
    configs: ParentCategoryConfigMap<TConfig>,
): TConfig | undefined {
    assertOwnConfigKey(category, configs);
    return configs[category];
}

/** Loads the parent item in the caller's tenant and checks update access; throws otherwise. */
export async function assertParentItemUpdateAccess(
    {
        category,
        itemId,
        userTenant,
        userId,
    }: { category: unknown; itemId: unknown; userTenant: AuthenticatedUserTenant; userId?: unknown },
    deps: ParentAccessDeps,
): Promise<DataRecord> {
    const industry = userTenant?.tenantId?.industry;
    const configs = deps.getConfigs(industry);
    assertOwnConfigKey(category, configs);
    const categoryConfig = configs[category];
    if (!isObjectIdString(itemId)) {
        throw new Error("Invalid parent item");
    }
    const tenantId = getMembershipTenantId(userTenant);
    const item = await findTenantItem({
        category,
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
