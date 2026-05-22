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
import { uploadFile } from "@moix197/file_explorer";
import { requireUserWithRole } from "@moix197/web_auth";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { basicModels } from "@/data/models/models";
import {
    checkIfItemExistsOnDb,
    updateItemFromDb,
    deleteItemFromDb,
} from "@moix197/db/server";
import FileSystemModel from "@/data/models/FileSystem.model";
import {
    getStorageClient,
    getFileExplorerConfig,
} from "@moix197/file_explorer/config";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { attachDocumentReference } from "@moix197/server-helpers";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { basicConfigs as configs } from "@/data/config/configs";

async function uploadFileRoute(req: Request): Promise<any> {
    // Extract form data first to get tenantId if available
    const formData = await req.formData();
    const body = Object.fromEntries(formData);
    const file = body.file;
    const { parentId, imageCategory, parentFolderId, tenantId, subFolder } =
        body;

    // STEP 1: Authenticate user
    const { userTenant } = await requireUserWithRole({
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
    try {
        // Check if parent item exists
        const parentItem = await checkIfItemExistsOnDb({
            category: imageCategory as string,
            data: { _id: parentFolderId },
            models: basicModels,
            skipNotFound: false,
        });

        // Check if user has access to this specific item
        const hasAccess = await checkUpdatePermission({
            userId: userTenant._id.toString(),
            category: imageCategory as string,
            itemId: parentFolderId as string,
            tenantId: userTenant.tenantId._id
                ? userTenant.tenantId._id.toString()
                : userTenant.tenantId.toString(),
            models: basicModels,
            item: parentItem,
            userRole: userTenant.role,
            industry: userTenant.tenantId.industry,
        });

        if (!hasAccess) {
            return {
                err: true,
                message: "You don't have access to upload files to this item",
            };
        }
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
                name: uploadedFile.name,
                url: uploadedFile.url,
                mimeType: uploadedFile.mimeType,
                size: uploadedFile.size,
                uploadedAt: new Date(),
                uploadedBy: userTenant._id.toString(),
            },
            activeTenantId,
            basicModels,
            {
                updateItemFromDb,
                validateValuesFromDataModelAndReturnOnlyValidOnes,
                configs,
            },
        );

        if (!attachResult.attached) {
            // ROLLBACK: Delete the uploaded file to maintain atomicity
            try {
                await deleteItemFromDb({
                    id: uploadedFile._id.toString(),
                    category: "fileSystem",
                    models: basicModels,
                });

                if (process.env.STORAGE_ENVIROMENT === "supabase") {
                    const supabase = getStorageClient();
                    const storageConfig = getFileExplorerConfig();
                    await supabase.storage
                        .from(storageConfig.bucketName)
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

export const POST = apiHandler({ POST: uploadFileRoute });
