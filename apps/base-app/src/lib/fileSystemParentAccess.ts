// Authorizes a client-supplied `<category>/<itemId>` file-folder target before any
// fileSystem write (createFolder, upload): known config key, ObjectId, an item
// lookup pinned to tenant, data scope and read visibility (buildReadableItemFilter,
// as /api/update) and the same per-item update check /api/update uses.
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import type { DataRecord } from "@moix197/helpers";
import type { VisibilityReadModels } from "@moix197/db/server";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import {
    buildReadableItemFilter,
    findTenantItem,
    getMembershipTenantId,
} from "@moix197/server-helpers/src/routeHelpers";
import type { TenantItemRead } from "@moix197/server-helpers/src/routeHelpers";
import type { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { getConfigByCategory } from "@/data/config/configs";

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

/** Loads the parent item the caller can read in its tenant and checks update access; throws otherwise. */
export async function assertParentItemUpdateAccess(
    {
        category,
        itemId,
        userTenant,
        userToken,
    }: { category: unknown; itemId: unknown; userTenant: AuthenticatedUserTenant; userToken?: unknown },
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
    const filter = await buildReadableItemFilter({
        category,
        id: itemId,
        cfgForCat: categoryConfig,
        userTenant,
        userToken,
        models: deps.models,
    });
    const rows = await deps.getDataFromDb({
        category,
        data: { ...filter },
        models: deps.models,
        modelKey: categoryConfig?.data?.model,
    });
    const item: DataRecord | null | undefined = Array.isArray(rows) ? rows[0] : rows;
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

/**
 * Throws unless the caller's role may update the item's document field stored
 * under `documentFolder`: the upload writes a reference to the file there.
 */
export function assertDocumentFieldUpdateAccess({
    category,
    documentFolder,
    item,
    userTenant,
    systemRole,
}: {
    category: string;
    documentFolder: string;
    item: DataRecord;
    userTenant: AuthenticatedUserTenant;
    systemRole?: string | null;
}): void {
    const { industry } = userTenant.tenantId;
    const categoryConfig = getConfigByCategory(industry)[category];
    const allowed = allowedFieldsForAction(
        categoryConfig,
        "update",
        { tenantRole: userTenant.role, systemRole },
        {
            categoryName: category,
            industry,
            tenantRoleKey: userTenant.role,
            parentCategory: typeof item.scope === "string" ? item.scope : undefined,
        },
    );
    const fields = categoryConfig?.forms?.update?.values ?? [];
    const isAllowed = fields.some((f) => f.type === "file" && f.documentFolder === documentFolder && allowed.has(f.name));
    if (!isAllowed) throw new Error("You don't have permission to update this document");
}

/**
 * Throws unless `folderId` is a fileSystem entry of the caller's tenant and, when it
 * lies in an item's folder (`<tenantId>/<category>/<itemId>[/...]`), they may update that item.
 */
export async function assertFolderUpdateAccess(
    { folderId, userTenant, userToken }: { folderId: unknown; userTenant: AuthenticatedUserTenant; userToken?: unknown },
    deps: ParentAccessDeps,
): Promise<void> {
    if (!isObjectIdString(folderId)) throw new Error("Invalid parent folder");
    const folder = await findTenantItem({
        category: "fileSystem",
        modelKey: "fileSystems",
        id: folderId,
        tenantId: getMembershipTenantId(userTenant),
        models: deps.models,
        getDataFromDb: deps.getDataFromDb,
    });
    if (typeof folder?.path !== "string") throw new Error("Parent folder not found");
    const [, category, itemId] = folder.path.split("/");
    if (!isObjectIdString(itemId)) return;
    await assertParentItemUpdateAccess({ category, itemId, userTenant, userToken }, deps);
}
