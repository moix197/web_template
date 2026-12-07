import { getNestedValue, isRecord } from "@moix197/helpers";

/** The text a text-like input shows for a state value: numbers and booleans are stringified; objects, null and undefined read as unset. */
export function readPathDisplayText(source: unknown, path: string): string | undefined {
    const value = getNestedValue(source, path);
    return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : undefined;
}

/** A stored file reference as the uploader shows it. */
export type StoredFile = {
    fileId?: string;
    name?: string;
    url?: string;
    mimeType?: string;
    size?: number;
    uploadedAt?: string;
};

function optionalText(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

/**
 * A stored file reference (`{ fileId, name, url, ... }`) at `path`. Only an
 * identifying `fileId` or `url` is required; optional subfields may be
 * `null` or missing. Anything else reads as no file (`null`).
 */
export function readPathFile(source: unknown, path: string): StoredFile | null {
    const value = getNestedValue(source, path);
    if (!isRecord(value)) return null;
    const fileId = optionalText(value.fileId);
    const url = optionalText(value.url);
    if (!fileId && !url) return null;
    return {
        fileId,
        url,
        name: optionalText(value.name),
        mimeType: optionalText(value.mimeType),
        uploadedAt: optionalText(value.uploadedAt),
        size: typeof value.size === "number" ? value.size : undefined,
    };
}
