import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
import { requireUserWithRole } from "@moix197/web_auth";
import { basicModels } from "@/data/models/models";
import FileSystemModel from "@/data/models/FileSystem.model";
import {
    getStorageClient,
    getFileExplorerConfig,
} from "@moix197/file_explorer/config";
import {
    updateItemFromDb,
    checkIfItemExistsOnDb,
    getDataFromDb,
    deleteItemFromDb,
} from "@moix197/db/server";
import {
    setNestedValue,
    roleHasGlobalVisibilityForCategory,
    isObjectIdString,
} from "@moix197/helpers";
import { getMembershipTenantId } from "@moix197/server-helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

interface DeleteFileRequest {
    fileId: string;
    activeTenantId: string;
}

interface DeleteFileResponse {
    err?: boolean;
    message: string;
}

async function deleteFile(req: Request): Promise<DeleteFileResponse> {
    const body = (await req.json()) as DeleteFileRequest;
    const { fileId, activeTenantId } = body;
    // Get authenticated user info
    const { userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`fileSystem:delete`],
        category: "fileSystems",
        models: basicModels,
        data: { tenantId: activeTenantId },
        populate: { path: "tenantId" },
    });

    if (!isObjectIdString(fileId)) {
        return {
            err: true,
            message: "A valid fileId is required",
        };
    }

    // Find the file (tenant-scoped; the ownership check below stays as a backstop)
    const file = await checkIfItemExistsOnDb({
        category: "fileSystems",
        data: { _id: fileId, tenantId: getMembershipTenantId(userTenant) },
        models: basicModels,
        skipNotFound: true, // Don't throw error if not found, handle it below
    });

    if (!file) {
        return {
            err: true,
            message: "File not found",
        };
    }

    // Security check: Verify tenant ownership
    // Handle both ObjectId and populated object cases
    const userTenantIdString = userTenant.tenantId?._id
        ? userTenant.tenantId._id.toString()
        : userTenant.tenantId?.toString();

    if (file.tenantId.toString() !== userTenantIdString) {
        return {
            err: true,
            message: "Unauthorized: File belongs to a different tenant",
        };
    }

    // Detect if this is a document reference file
    // Document files have rootName = subfolder name (e.g., "contract", "timeline")
    // Normal files have rootName = parent item ID
    const pathParts = file.path.split("/");
    const isDocumentReference =
        file.rootName &&
        pathParts.length >= 3 &&
        file.rootName === pathParts[2]; // rootName matches subfolder name

    let parentCategory: string | null = null;
    let parentItemId: string | null = null;
    let documentFolder: string | null = null;

    if (isDocumentReference) {
        // Parse path: "projects/abc123/contract/file.pdf"
        parentCategory = pathParts[0]; // "projects"
        parentItemId = pathParts[1]; // "abc123"
        documentFolder = pathParts[2]; // "contract"
    }

    // Permission check: Only uploader or admin can delete
    const isUploader =
        file.uploadedBy?.toString() === userTenant._id.toString();
    const isAdmin = roleHasGlobalVisibilityForCategory(
        userTenant.role,
        userTenant.tenantId?.industry || "system",
        "fileSystem"
    );

    if (!isUploader && !isAdmin) {
        return {
            err: true,
            message: "Unauthorized: You can only delete files you uploaded",
        };
    }

    // Check if it's a directory
    if (file.isDirectory) {
        // Check if directory has children
        const children = await getDataFromDb({
            category: "fileSystem",
            data: { parentId: file._id },
            models: basicModels,
            modelKey: "fileSystems", // Model is registered as "fileSystems" (plural)
        });
        if (children.length > 0) {
            return {
                err: true,
                message: "Cannot delete a folder that contains files",
            };
        }
    }

    // ATOMIC OPERATION: If document reference file, update parent item FIRST
    // This ensures we don't orphan files or leave broken references
    if (
        isDocumentReference &&
        parentCategory &&
        parentItemId &&
        documentFolder
    ) {
        try {
            // Use $unset to properly remove the documentReferences field
            // Empty objects don't work because flattenUpdateObject skips them
            const fieldPath = `documentReferences.${documentFolder}`;

            // Update parent item (throws on failure)
            await updateItemFromDb({
                id: parentItemId,
                category: parentCategory,
                data: {}, // Required but unused when customUpdateField is provided
                models: basicModels,
                customUpdateField: {
                    $unset: { [fieldPath]: "" }, // MongoDB $unset operator removes the field
                },
            });

            console.log(
                `✅ Cleared ${parentCategory}.documentReferences.${documentFolder}`
            );
        } catch (error) {
            // Parent update failed - abort entire operation
            console.error("Failed to update parent item:", error);
            return {
                err: true,
                message:
                    "Failed to update document reference. Delete aborted to maintain data integrity.",
            };
        }
    }

    // Proceed with file deletion only if parent update succeeded (or not needed)
    try {
        // Delete from Supabase storage if it's a file

        if (
            !file.isDirectory &&
            process.env.STORAGE_ENVIROMENT === "supabase"
        ) {
            const supabase = getStorageClient();
            const config = getFileExplorerConfig();
            const removeResult = await supabase.storage
                .from(config.bucketName)
                .remove([file.path]);
            const deleteError = removeResult.error;
            // Widened so the error/data union is not narrowed to data: null
            const deleted: unknown[] | null = removeResult.data;

            // Supabase returns data array with deleted file info on success
            // Only treat as error if deletion actually failed (no data returned)
            if (deleteError && (!deleted || deleted.length === 0)) {
                console.error("Supabase delete error:", deleteError);
                throw new UserFacingError("Failed to delete file from storage", 502);
            }

            console.log(`✅ Deleted from storage: ${file.path}`);
        }

        // Delete from database
        await deleteItemFromDb({
            id: fileId,
            category: "fileSystem",
            models: basicModels,
            modelKey: "fileSystems", // Model is registered as "fileSystems" (plural)
        });

        console.log(`✅ Deleted file: ${file.name}`);

        // Broadcast fileSystem deletion to notify clients
        const broadcastTenantId = userTenant.tenantId._id
            ? userTenant.tenantId._id.toString()
            : userTenant.tenantId.toString();

        await secureBroadcast({
            event: "category:itemDeleted",
            category: "fileSystem",
            itemId: fileId,
            tenantId: broadcastTenantId,
        });

        return {
            err: false,
            message: "File deleted successfully",
        };
    } catch (error) {
        // File deletion failed - attempt rollback if this was a document reference
        if (
            isDocumentReference &&
            parentCategory &&
            parentItemId &&
            documentFolder
        ) {
            console.error(
                "File deletion failed, attempting to restore documentReferences..."
            );
            try {
                // Restore the documentReferences field with file metadata
                // Use direct field path to avoid flattenUpdateObject issues
                const fieldPath = `documentReferences.${documentFolder}`;
                const updateData = {
                    [fieldPath]: {
                        fileId: file._id.toString(),
                        name: file.name,
                        url: file.url,
                        mimeType: file.mimeType,
                        size: file.size,
                        uploadedAt: file.createdAt || new Date(),
                    },
                };

                await updateItemFromDb({
                    id: parentItemId,
                    category: parentCategory,
                    data: updateData,
                    models: basicModels,
                });

                console.log(
                    `✅ Rolled back documentReferences.${documentFolder}`
                );
            } catch (rollbackError) {
                console.error("CRITICAL: Rollback failed:", rollbackError);
                // Log this as a critical error - manual intervention may be needed
            }
        }

        return {
            err: true,
            message:
                error instanceof Error
                    ? error.message
                    : "Failed to delete file",
        };
    }
}

export const POST = apiHandler({ POST: deleteFile });
