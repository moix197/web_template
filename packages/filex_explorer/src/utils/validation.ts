// Pure validators for client-supplied file-explorer inputs. No DB or storage access.
import { isObjectIdString } from "@moix197/helpers/src/objectId";

// A storage key / Mongo path segment: no dots, slashes, `$` or whitespace.
const STORAGE_SEGMENT_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** True for a value safe to use as one storage-key segment and one Mongo field-path segment. */
export function isSafeStorageSegment(value: unknown): value is string {
    return typeof value === "string" && STORAGE_SEGMENT_PATTERN.test(value);
}

/**
 * Validates the item-folder target (`<category>/<itemId>`) a folder or upload goes under.
 * Both are optional, but an item id needs a category. Throws on invalid input.
 */
export function assertValidFolderTarget(category: unknown, itemId: unknown): void {
    const hasCategory = category !== undefined && category !== null && category !== "";
    const hasItemId = itemId !== undefined && itemId !== null && itemId !== "";
    if (hasCategory && !isSafeStorageSegment(category)) {
        throw new Error("Invalid parent category");
    }
    if (hasItemId && (!hasCategory || !isObjectIdString(itemId))) {
        throw new Error("Invalid parent item");
    }
}

/** True when `childPath` is `rootPath` itself or nested under it. */
export function isWithinFolder(childPath: unknown, rootPath: unknown): boolean {
    if (typeof childPath !== "string" || typeof rootPath !== "string" || !rootPath) {
        return false;
    }
    return childPath === rootPath || childPath.startsWith(`${rootPath}/`);
}

const DEFAULT_MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Upload size cap in bytes: `UPLOAD_MAX_BYTES` when a positive integer, else 25 MiB. */
export function getMaxUploadBytes(env: Record<string, string | undefined> = process.env): number {
    const parsed = Number(env.UPLOAD_MAX_BYTES);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_UPLOAD_BYTES;
}

// Types served back with their own content type. Anything else (HTML, SVG, scripts, ...)
// is stored as an opaque download so it can never render inline from our storage origin.
const ALLOWED_MIME_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/avif",
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/zip",
    "audio/mpeg",
    "video/mp4",
]);

/** Client content type if allowlisted, otherwise `application/octet-stream`. */
export function getStoredMimeType(clientType: unknown): string {
    const normalized = typeof clientType === "string" ? clientType.trim().toLowerCase() : "";
    return ALLOWED_MIME_TYPES.has(normalized) ? normalized : "application/octet-stream";
}
