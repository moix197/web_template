import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { isWithinFolder } from "../utils/validation";
import { isFolderRef } from "../utils/fileSystemDoc";
import type { FileSystemModel, FolderRef } from "../types";

/**
 * Loads a client-supplied folder id, pinned to the caller's tenant and, when given,
 * to the item root folder the caller was authorized for. Throws when not found.
 */
export async function findTenantParentFolder(
    fileSystemModel: FileSystemModel | null,
    parentId: unknown,
    tenantId: string,
    rootPath?: string,
): Promise<FolderRef> {
    if (!isObjectIdString(parentId)) throw new Error("Invalid parent folder");
    const parent = await fileSystemModel?.findOne({ _id: parentId, tenantId, isDirectory: true });
    if (!isFolderRef(parent)) throw new Error("Parent folder not found");
    if (rootPath && !isWithinFolder(parent.path, rootPath)) {
        throw new Error("Parent folder not found");
    }
    return parent;
}
