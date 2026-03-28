import path from "path";
import fs from "fs";
import { sanitizeFileName } from "@moix197/helpers";
import { getOrCreateParentFolder, getRelatedPaths, getParentObjFromDb } from "../utils/helpers";
import { getFileExplorerConfig, isPrivateBucketMode } from "../../config";
import { getStorageClient } from "../../config";
//import { insertDocument, fileSystemModel } from "../../index";

interface UploadFileProps {
    file: any;
    parentId?: string;
    imageCategory?: string;
    parentFolderId?: string;
    subFolder?: string; // Optional subfolder within parent (e.g., "contract", "timeline")
    uploadedBy?: string;
    uploadedByDisplay?: {
        name?: string;
        email?: string;
    };
    tenantId?: string;
}

async function uploadFile({
    file,
    parentId,
    imageCategory = "",
    parentFolderId = "",
    subFolder,
    uploadedBy,
    uploadedByDisplay,
    tenantId,
}: UploadFileProps) {
    if (!file) {
        throw new Error("Couldn't upload the file");
    }

    const sanitizedFileName = sanitizeFileName(file.name);

    const { enviroment, fileSystemModel, insertDocument } =
        getFileExplorerConfig();

    const rootParent = await getOrCreateParentFolder(
        imageCategory,
        parentFolderId,
        tenantId
    );

    // If subFolder is provided, create/get subfolder within parent
    let actualParentId = parentId || rootParent?._id;

    if (subFolder && rootParent) {
        const subFolderDoc = await getParentObjFromDb(
            subFolder,                              // name: e.g., "contract"
            `${rootParent.path}/${subFolder}`,      // path: e.g., "projects/{projectId}/contract"
            rootParent._id,                         // parent: the project folder's _id
            imageCategory,                          // rootName: e.g., "projects"
            tenantId
        );
        actualParentId = subFolderDoc._id;
    }

    const { itemPath, fullItemPath, parentFolderPath, fullParentFolderPath } =
        await getRelatedPaths(
            actualParentId,
            sanitizedFileName,
            actualParentId === rootParent?._id ? rootParent : null
        );

    // STEP 1: Upload to storage FIRST (if this fails, no DB record is created)
    let fileUrl: string | null = null;

    if (enviroment == "supabase") {
        await uploadFileToSupabase({ filePath: itemPath, file });

        // STEP 1.5: Generate long-lived signed URL (30 years)
        // Use same path that was used for upload
        fileUrl = await generateFileUrl(itemPath);
    } else {
        await uploadFiletoFileSystem({
            fullParentFolderPath,
            file,
            fileName: sanitizedFileName,
        });

        // For local file system, construct public URL
        fileUrl = `${process.env.NEXT_PUBLIC_IMAGE_BASE_URL}/${itemPath}`;
    }

    // STEP 2: Create database record ONLY if upload succeeded
    const fileDoc = await insertDocument(
        fileSystemModel,
        {
            name: sanitizedFileName,
            isDirectory: false,
            path: itemPath,
            parentId: actualParentId,
            size: file.size,
            // Use subfolder name as rootName if in subfolder (hides from main file list)
            // Otherwise use parent item ID (shows in main file list)
            rootName: subFolder || rootParent.name,
            mimeType: file.type,
            uploadedBy,
            uploadedByDisplay,
            tenantId,
            url: fileUrl, // Store generated URL
        },
        "We couldn't upload the file, please try again later"
    );

    // Return the created file document
    return fileDoc;
}

interface uploadFileToSupabase {
    file: any;
    filePath: string;
}

async function uploadFileToSupabase({ filePath, file }: uploadFileToSupabase) {
    const supabase = getStorageClient();
    const config = getFileExplorerConfig();
    const bucketName = config.bucketName || "files";
    const buffer = Buffer.from(await file.arrayBuffer());

    const { error: uploadError } = await supabase.storage
        .from(bucketName)
        .upload(filePath, buffer, {
            contentType: file.type,
            upsert: false, // prevent overwrite
        });

    console.log("error", uploadError);

    if (uploadError) {
        throw new Error("Upload to storage failed");
    }
}

interface uploadFiletoFileSystem {
    file: any;
    fullParentFolderPath: string;
    fileName: string;
}

async function uploadFiletoFileSystem({
    fullParentFolderPath,
    file,
    fileName,
}: uploadFiletoFileSystem) {
    if (!fs.existsSync(fullParentFolderPath)) {
        await fs.promises.mkdir(fullParentFolderPath, { recursive: true });
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    fs.writeFileSync(path.resolve(fullParentFolderPath, fileName), buffer);
}

/**
 * Generate a URL for accessing the file
 * - For private buckets: Generate long-lived signed URL (30 years)
 * - For public buckets: Return public URL
 */
async function generateFileUrl(filePath: string): Promise<string | null> {
    const config = getFileExplorerConfig();
    const bucketName = config.bucketName || "files";

    if (isPrivateBucketMode()) {
        // Private bucket - generate signed URL with 30-year expiry
        const thirtyYearsInSeconds = 30 * 365 * 24 * 60 * 60; // 946,080,000 seconds

        try {
            const { data, error } = await getStorageClient()
                .storage.from(bucketName)
                .createSignedUrl(filePath, thirtyYearsInSeconds);

            if (error) {
                console.error("Error generating signed URL:", error);
                return null;
            }

            return data?.signedUrl || null;
        } catch (error) {
            console.error("Exception generating signed URL:", error);
            return null;
        }
    } else {
        // Public bucket - return public URL
        const { data } = getStorageClient()
            .storage.from(bucketName)
            .getPublicUrl(filePath);

        return data?.publicUrl || null;
    }
}

export { uploadFile };
