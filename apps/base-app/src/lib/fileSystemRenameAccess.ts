// Authorizes renaming a fileSystem entry: the same owner rule as delete (uploader,
// or a role with global fileSystem visibility) plus the per-item update check
// upload/createFolder run on the item folder the entry lives in.
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import {
    findTenantItem,
    getMembershipTenantId,
} from "@moix197/server-helpers/src/routeHelpers";
import { assertParentItemUpdateAccess } from "./fileSystemParentAccess";
import type { ParentAccessDeps } from "./fileSystemParentAccess";

export interface RenameAccessDeps extends ParentAccessDeps {
    /** `roleHasGlobalVisibilityForCategory` (injected: its module pulls the role registry). */
    hasGlobalVisibility: (
        role: string | null | undefined,
        industry: string,
        category: string,
        systemRole?: string | null,
    ) => boolean;
}

/** `<tenantId>/<category>/<itemId>/...` -> the item folder's category and id, or null. */
function itemFolderOf(path: unknown): { category: string; itemId: string } | null {
    if (typeof path !== "string") return null;
    const [, category, itemId, ...rest] = path.split("/");
    if (!category || !itemId || rest.length === 0) return null;
    return { category, itemId };
}

function isUploaderOrAdmin(
    file: Record<string, unknown>,
    userTenant: AuthenticatedUserTenant,
    userToken: unknown,
    deps: RenameAccessDeps,
): boolean {
    const uploadedBy = idToString(file.uploadedBy);
    if (uploadedBy && uploadedBy === idToString(userTenant._id)) return true;
    // The session's system role (e.g. a system owner) counts as well as the tenant role.
    const systemRole = readProperty(userToken, "role");
    return deps.hasGlobalVisibility(
        userTenant.role,
        userTenant.tenantId?.industry || "system",
        "fileSystem",
        typeof systemRole === "string" ? systemRole : null,
    );
}

/** Throws unless the caller may rename fileSystem entry `fileId` of their tenant. */
export async function assertFileSystemRenameAccess(
    { fileId, userTenant, userToken }: { fileId: unknown; userTenant: AuthenticatedUserTenant; userToken?: unknown },
    deps: RenameAccessDeps,
): Promise<void> {
    if (!isObjectIdString(fileId)) throw new Error("A valid item is required");
    const file = await findTenantItem({
        category: "fileSystem",
        modelKey: "fileSystems",
        id: fileId,
        tenantId: getMembershipTenantId(userTenant),
        models: deps.models,
        getDataFromDb: deps.getDataFromDb,
    });
    if (!file) throw new Error("File not found");
    if (!isUploaderOrAdmin(file, userTenant, userToken, deps)) {
        throw new Error("Only the uploader or an admin can rename this item");
    }
    const folder = itemFolderOf(file.path);
    if (!folder) throw new Error("This folder can't be renamed");
    await assertParentItemUpdateAccess({ ...folder, userTenant, userToken }, deps);
}
