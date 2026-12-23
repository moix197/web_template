import path from "path";
import fs from "fs";
import { getFileExplorerConfig, getStorageClient } from "../../config";
import { requireUploadsRoot } from "../utils/uploadsRoot";

/** True for a relative storage key with no traversal, absolute or backslash segments. */
export function isSafeStoragePath(filePath: unknown): filePath is string {
    if (typeof filePath !== "string" || filePath.length === 0) return false;
    if (filePath.startsWith("/") || filePath.includes("\\") || filePath.includes("\0")) {
        return false;
    }
    return filePath.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * Reads a stored file by its storage key (the fileSystem record's `path`) from the
 * same backend uploadFile wrote to. Never fetches a URL. Throws above `maxBytes`.
 */
export async function readStoredFile(filePath: string, maxBytes: number): Promise<Buffer> {
    if (!isSafeStoragePath(filePath)) {
        throw new Error("Invalid file path");
    }
    const { enviroment, bucketName } = getFileExplorerConfig();
    return enviroment === "supabase"
        ? readFromSupabase(filePath, bucketName || "files", maxBytes)
        : readFromLocalDisk(filePath, maxBytes);
}

async function readFromSupabase(filePath: string, bucketName: string, maxBytes: number) {
    const { data, error } = await getStorageClient().storage.from(bucketName).download(filePath);
    if (error || !data) {
        throw new Error("Could not download the file from storage");
    }
    if (data.size > maxBytes) {
        throw new Error("File is too large");
    }
    return Buffer.from(await data.arrayBuffer());
}

async function readFromLocalDisk(filePath: string, maxBytes: number) {
    const root = path.resolve(requireUploadsRoot());
    const fullPath = path.resolve(root, filePath);
    if (!fullPath.startsWith(root + path.sep)) {
        throw new Error("Invalid file path");
    }
    const { size } = await fs.promises.stat(fullPath);
    if (size > maxBytes) {
        throw new Error("File is too large");
    }
    return fs.promises.readFile(fullPath);
}
