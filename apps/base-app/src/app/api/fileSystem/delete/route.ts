import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import {
    getStorageClient,
    getFileExplorerConfig,
} from "@moix197/file_explorer/config";
import {
    checkIfItemExistsOnDb,
    getDataFromDb,
    updateItemFromDb,
    deleteItemFromDb,
} from "@moix197/db/server";
import { roleHasGlobalVisibilityForCategory } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { detachDocumentReference } from "@moix197/server-helpers";

interface DeleteFileRequest {
    fileId: string;
    activeTenantId: string;
}

interface DeleteFileResponse {
    err?: boolean;
    message: string;
}

async function deleteFile(): Promise<DeleteFileResponse> {
    const ctx = getRequestContext();
    const body = ctx.body as DeleteFileRequest;
    const { fileId } = body;
    const { userTenant } = ctx;

    if (!fileId) {
        return {
            err: true,
            message: "fileId is required",
        };
    }

    // Find the file
    const file = await checkIfItemExistsOnDb({
        category: "fileSystems",
        data: { _id: fileId },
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

    const detachResult = await detachDocumentReference(file, basicModels, {
        getDataFromDb,
        updateItemFromDb,
    });
    if (!detachResult.detached && detachResult.reason !== "no-reference") {
        console.warn("[fileSystem/delete] detachDocumentReference:", detachResult);
    }

    // Delete from Supabase storage if it's a file
    if (
        !file.isDirectory &&
        process.env.STORAGE_ENVIROMENT === "supabase"
    ) {
        const supabase = getStorageClient();
        const config = getFileExplorerConfig();
        const { data, error: deleteError } = await supabase.storage
            .from(config.bucketName)
            .remove([file.path]);

        // Supabase returns data array with deleted file info on success
        // Only treat as error if deletion actually failed (no data returned)
        if (deleteError && (!data || data.length === 0)) {
            console.error("Supabase delete error:", deleteError);
            throw new UserFacingError({ key: "errors.fileStorageDeleteFailed", statusCode: 502 });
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
}

export const POST = apiHandler(
    { POST: deleteFile },
    {
        auth: {
            action: "delete",
            systemRoles: ["owner", "user"],
            requiredPermissions: ["fileSystem:delete"],
            tenantIdFrom: (ctx) =>
                (ctx.body as DeleteFileRequest | null)?.activeTenantId,
        },
    },
);
