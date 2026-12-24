// Auth not migrated to middleware: this route accepts `multipart/form-data`,
// which `bodyParse` leaves unread, and the membership lookup needs `tenantId`
// from the form. Order matters: the session is verified BEFORE the body is
// read (an anonymous client cannot make the server buffer a body), the body is
// read behind a streamed byte cap, then membership/permissions are checked.
// See plans/API_MIDDLEWARE_FRAMEWORK.md Phase 8.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { getMaxUploadBytes, uploadFile } from "@moix197/file_explorer";
import { getVerifiedSessionUser, requireUserWithRole } from "@moix197/web_auth";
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
import { assertDocumentFieldUpdateAccess, assertParentItemUpdateAccess } from "@/lib/fileSystemParentAccess";
import { assertIndustryFeature } from "@/lib/industryFeatures";
import type { DataRecord } from "@moix197/helpers";
import {
    BodyTooLargeError,
    bodyTooLargeResponse,
    readBoundedFormData,
    rejectDeclaredBodyLength,
} from "@/lib/boundedRequestBody";

// Room for multipart boundaries and the small text fields next to the file.
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const FILE_TOO_LARGE_MESSAGE = "File is too large";

function maxUploadBodyBytes(): number {
    return getMaxUploadBytes() + MULTIPART_OVERHEAD_BYTES;
}

/** The multipart body, read only up to the upload cap (a lying Content-Length cannot bypass it). */
async function readUploadForm(req: Request): Promise<FormData | Response> {
    try {
        return await readBoundedFormData(req, maxUploadBodyBytes());
    } catch (error) {
        if (error instanceof BodyTooLargeError) return bodyTooLargeResponse(FILE_TOO_LARGE_MESSAGE);
        throw error;
    }
}

async function uploadFileRoute(req: Request) {
    const lengthRejection = rejectDeclaredBodyLength(req, maxUploadBodyBytes(), {
        tooLargeMessage: FILE_TOO_LARGE_MESSAGE,
    });
    if (lengthRejection) return lengthRejection;

    // Session first: needs no body, so anonymous callers never get it buffered.
    await getVerifiedSessionUser({ req, models: basicModels });

    const formData = await readUploadForm(req);
    if (formData instanceof Response) return formData;
    const body = Object.fromEntries(formData);
    const file = body.file;
    const { parentId, imageCategory, parentFolderId, tenantId, subFolder } =
        body;

    // STEP 1: Authorize the membership named in the form
    const { userTenant, userToken } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`fileSystem:create`],
        // Roles that see files only under some parents (wedding videographers and editors) upload too: STEP 3 checks the item.
        scopedGrantCovers: ["fileSystem:create"],
        category: "userTenants",
        models: basicModels,
        data: tenantId ? { tenantId } : undefined,
        populate: { path: "tenantId" },
    });

    // STEP 2: Check userTenant exists
    if (!userTenant) {
        return {
            err: true,
            message: "Authentication failed",
        };
    }

    // The feature gate's workspace layer, in-handler: auth runs here, not in
    // middleware, so `featureGateMiddleware` only applied the deployment layer.
    assertIndustryFeature(userTenant, "files");

    // A paused tenant is read-only (ended subscription or trial).
    assertWorkspaceWritable(userTenant);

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
        const item = await assertParentItemUpdateAccess(
            {
                category: imageCategory,
                itemId: parentFolderId,
                userTenant,
                userToken,
            },
            {
                getConfigs: getConfigByCategory,
                getDataFromDb: getDataFromDb<DataRecord>,
                checkUpdatePermission,
                models: basicModels,
            },
        );
        // `subFolder` also writes a document reference onto the item (STEP 5).
        if (subFolder) {
            assertDocumentFieldUpdateAccess({
                category: String(imageCategory),
                documentFolder: String(subFolder),
                item,
                userTenant,
                systemRole: userToken?.role,
            });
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

    // Unreachable: the access check above refuses anything but strings.
    if (typeof imageCategory !== "string" || typeof parentFolderId !== "string") {
        throw new Error("Invalid parent item");
    }

    // STEP 4: Upload file with user info
    let uploadedFile: Awaited<ReturnType<typeof uploadFile>>;
    try {
        uploadedFile = await uploadFile({
            // Multipart fields may be missing, text or a file: uploadFile refuses a
            // `file` without a size, a `parentId` that is no folder id and an unsafe `subFolder`.
            file: file as File,
            parentId: parentId as string | undefined,
            imageCategory,
            parentFolderId,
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
    if (typeof subFolder === "string" && subFolder && uploadedFile) {
        const activeTenantId = userTenant.tenantId._id
            ? userTenant.tenantId._id.toString()
            : userTenant.tenantId.toString();

        const attachResult = await attachDocumentReference(
            uploadedFile._id.toString(),
            imageCategory,
            parentFolderId,
            subFolder,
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
        // Multipart is uncapped by bodyParse only on this route: it verifies the
        // session before reading and caps the stream itself (readUploadForm).
        bodyParse: { multipart: true },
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
