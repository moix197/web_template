import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { serverT } from "@moix197/i18n/server";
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
import {
    roleHasGlobalVisibilityForCategory,
    isObjectIdString,
} from "@moix197/helpers";
import { getMembershipTenantId } from "@moix197/server-helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { detachDocumentReference } from "@moix197/server-helpers";
import type { FileDoc } from "@moix197/server-helpers";
import type { DataRecord, IdLike } from "@moix197/helpers";

/** A stored `fileSystems` row: the fields this route reads. */
interface StoredFileSystemDoc extends FileDoc {
    uploadedBy?: IdLike | null;
    isDirectory?: boolean;
    name?: string;
}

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
    const userTenant = requireRouteUserTenant(ctx);
    // A paused tenant is read-only (ended subscription or trial).
    assertWorkspaceWritable(userTenant);

    if (!isObjectIdString(fileId)) {
        throw new UserFacingError({ key: "errors.fileIdRequired", statusCode: 400 });
    }

    // Find the file (tenant-scoped; the ownership check below stays as a backstop)
    const file = await checkIfItemExistsOnDb<StoredFileSystemDoc>({
        category: "fileSystems",
        data: { _id: fileId, tenantId: getMembershipTenantId(userTenant) },
        models: basicModels,
        skipNotFound: true, // Don't throw error if not found, handle it below
    });

    if (!file) {
        throw new UserFacingError({ key: "errors.fileNotFound", statusCode: 404 });
    }

    // Security check: Verify tenant ownership
    // Handle both ObjectId and populated object cases
    const userTenantIdString = userTenant.tenantId?._id
        ? userTenant.tenantId._id.toString()
        : userTenant.tenantId?.toString();

    if (file.tenantId.toString() !== userTenantIdString) {
        throw new UserFacingError({ key: "errors.fileTenantMismatch", statusCode: 403 });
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
        throw new UserFacingError({ key: "errors.fileDeleteNotOwner", statusCode: 403 });
    }

    // Check if it's a directory
    if (file.isDirectory) {
        // Check if directory has children
        const children = await getDataFromDb<DataRecord>({
            category: "fileSystem",
            data: { parentId: file._id },
            models: basicModels,
            modelKey: "fileSystems", // Model is registered as "fileSystems" (plural)
        });
        if (children.length > 0) {
            throw new UserFacingError({ key: "errors.folderNotEmpty", statusCode: 409 });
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
            .from(String(config.bucketName))
            .remove([file.path]);

        // Supabase returns data array with deleted file info on success
        // Only treat as error if deletion actually failed (no data returned)
        // (the SDK types data as null whenever error is set; read it untyped to keep that check)
        const deletedEntries = (data as unknown[] | null)?.length ?? 0;
        if (deleteError && deletedEntries === 0) {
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
        filterValues: { tenantId: getMembershipTenantId(userTenant) },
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
        message: serverT("success.fileDeleted"),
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
