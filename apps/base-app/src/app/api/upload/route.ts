// Auth not migrated to middleware — this route accepts `multipart/form-data`,
// not JSON, so `bodyParse` leaves `ctx.body = null` (by design — handlers
// must be free to call `req.formData()` themselves). The current auth
// gate scopes membership lookup by `tenantId` extracted from the form,
// and pulling that field in a function resolver would require cloning
// the entire multipart payload (potentially large file uploads) just to
// read one string. Inline call retained until the framework grows a
// multipart-aware resolver or the API moves `tenantId` to a query/header.
// See plans/API_MIDDLEWARE_FRAMEWORK.md Phase 8.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getMaxUploadBytes, uploadFile } from "@moix197/file_explorer";
import { requireUserWithRole } from "@moix197/web_auth";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { basicModels } from "@/data/models/models";
import {
    getDataFromDb,
    updateItemFromDb,
    deleteItemFromDb,
} from "@moix197/db/server";
import {
    getStorageClient,
    getFileExplorerConfig,
} from "@moix197/file_explorer/config";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { attachDocumentReference } from "@moix197/server-helpers";
import { getConfigByCategory } from "@/data/config/configs";
import { assertParentItemUpdateAccess } from "@/lib/fileSystemParentAccess";
import type { DataRecord } from "@moix197/helpers";

// Room for multipart boundaries and the small text fields next to the file.
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

// Rejects oversized bodies from the declared length, before req.formData() buffers them.
function isDeclaredBodyTooLarge(req: Request): boolean {
    const declared = Number(req.headers.get("content-length"));
    return Number.isFinite(declared) && declared > getMaxUploadBytes() + MULTIPART_OVERHEAD_BYTES;
}

async function uploadFileRoute(req: Request) {
    if (isDeclaredBodyTooLarge(req)) {
        return { err: true, message: "File is too large" };
    }

    // Extract form data first to get tenantId if available
    const formData = await req.formData();
    const body = Object.fromEntries(formData);
    const file = body.file;
    const { parentId, imageCategory, parentFolderId, tenantId, subFolder } =
        body;

    // STEP 1: Authenticate user
    const { userTenant, userToken } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`fileSystem:create`],
        category: "userTenants",
        models: basicModels,
        data: tenantId ? { tenantId: tenantId as string } : undefined,
        populate: { path: "tenantId" },
    });

    // STEP 2: Check userTenant exists
    if (!userTenant) {
        return {
            err: true,
            message: "Authentication failed",
        };
    }

    // STEP 3: Validate access to parent item
    // Security: We check different scenarios to prevent unauthorized uploads

    const hasParentFolderId = parentFolderId && parentFolderId !== "";
    const hasImageCategory = imageCategory && imageCategory !== "";

    if (!hasParentFolderId || !hasImageCategory) {
        // Case 2: Only one parameter provided - REJECT (incomplete/suspicious)
        return {
            err: true,
            message:
                "Both parentFolderId and imageCategory must be provided together when uploading to an item folder",
        };
    }

    // Case 1: Uploading to a specific item's folder - MUST check item access
    // (known config key, tenant-scoped lookup, per-item update permission).
    try {
        await assertParentItemUpdateAccess(
            {
                category: imageCategory,
                itemId: parentFolderId,
                userTenant,
                userId: userToken?.id,
            },
            {
                getConfigs: getConfigByCategory,
                getDataFromDb: getDataFromDb<DataRecord>,
                checkUpdatePermission,
                models: basicModels,
            },
        );
    } catch (error) {
        return {
            err: true,
            message:
                error instanceof Error
                    ? error.message
                    : "Failed to validate access to parent item",
        };
    }

    // STEP 4: Upload file with user info
    let uploadedFile;
    try {
        uploadedFile = await uploadFile({
            file: file as File,
            parentId: parentId as string,
            imageCategory: imageCategory as string,
            parentFolderId: parentFolderId as string,
            subFolder: subFolder as string | undefined,
            uploadedBy: userTenant._id.toString(),
            uploadedByDisplay: {
                name: userTenant.display?.name,
                email: userTenant.display?.email,
            },
            tenantId: userTenant.tenantId._id
                ? userTenant.tenantId._id.toString()
                : userTenant.tenantId.toString(),
        });
        console.log("uploadedFile", uploadedFile);
    } catch (error) {
        console.log("error", error);
        return {
            err: true,
            message:
                error instanceof Error
                    ? error.message
                    : "Failed to upload file to storage",
        };
    }

    // STEP 5: Attach documentRef back-reference if subFolder specified.
    // attachDocumentReference writes the file metadata onto the parent item and
    // stores the back-reference on the filesystem doc for O(1) delete cleanup.
    // On failure the helper rolls back the parent write; we then roll back the upload.
    if (subFolder && uploadedFile) {
        const activeTenantId = userTenant.tenantId._id
            ? userTenant.tenantId._id.toString()
            : userTenant.tenantId.toString();

        const attachResult = await attachDocumentReference(
            uploadedFile._id.toString(),
            imageCategory as string,
            parentFolderId as string,
            subFolder as string,
            {
                fileId: uploadedFile._id.toString(),
                name: uploadedFile.name,
                url: uploadedFile.url,
                mimeType: uploadedFile.mimeType,
                size: uploadedFile.size,
                uploadedAt: new Date(),
                uploadedBy: userTenant._id.toString(),
            },
            activeTenantId,
            basicModels,
            { updateItemFromDb },
        );

        if (!attachResult.attached) {
            // ROLLBACK: Delete the uploaded file to maintain atomicity
            try {
                await deleteItemFromDb({
                    id: uploadedFile._id.toString(),
                    category: "fileSystem",
                    modelKey: "fileSystems",
                    models: basicModels,
                    filterValues: { tenantId: activeTenantId },
                });

                if (process.env.STORAGE_ENVIROMENT === "supabase") {
                    const supabase = getStorageClient();
                    const storageConfig = getFileExplorerConfig();
                    await supabase.storage
                        .from(String(storageConfig.bucketName))
                        .remove([uploadedFile.path]);
                }
            } catch (rollbackError) {
                console.error(
                    "CRITICAL: Upload rollback failed:",
                    rollbackError,
                );
            }

            return {
                err: true,
                message:
                    "Failed to update document reference. Upload rolled back to maintain data integrity.",
            };
        }
    }

    // Broadcast fileSystem update to notify clients
    const broadcastTenantId = userTenant.tenantId._id
        ? userTenant.tenantId._id.toString()
        : userTenant.tenantId.toString();

    await secureBroadcast({
        event: "category:itemCreated",
        category: "fileSystem",
        itemId: uploadedFile._id.toString(),
        tenantId: broadcastTenantId,
    });

    return {
        message: `File uploaded successfully`,
        value: uploadedFile, // Return the uploaded file data for callback
    };
}

export const POST = apiHandler(
    { POST: uploadFileRoute },
    {
        rateLimit: {
            strategy: "token-bucket",
            prefix: "upload",
            limit: 5,
            windowMs: 0,
            burst: 5,
            rate: 1,
            keyBy: ["ip"],
        },
    },
);
