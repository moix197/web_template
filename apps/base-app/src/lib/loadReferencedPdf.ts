// Loads the PDF an item's file field points at, by the fileSystem record id and
// tenant, never by the user-settable `url` (which would be an SSRF vector).
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { findTenantItem } from "@moix197/server-helpers/src/routeHelpers";

export interface LoadReferencedPdfDeps {
    getDataFromDb: (args: any) => Promise<any>;
    readStoredFile: (filePath: string, maxBytes: number) => Promise<Buffer>;
    models: any;
    maxBytes: number;
}

export type LoadReferencedPdfResult =
    | { ok: true; buffer: Buffer }
    | { ok: false; reason: "not-found" | "not-pdf" | "too-large" };

/** Tenant-scoped fileSystem record for `fileReference.fileId`, or null. */
export async function findReferencedFile(
    fileReference: any,
    tenantId: string,
    deps: Pick<LoadReferencedPdfDeps, "getDataFromDb" | "models">,
): Promise<any | null> {
    const fileId = fileReference?.fileId;
    if (!isObjectIdString(fileId)) return null;
    const file = await findTenantItem({
        category: "fileSystem",
        modelKey: "fileSystems",
        id: fileId,
        tenantId,
        models: deps.models,
        getDataFromDb: deps.getDataFromDb,
    });
    return file && !file.isDirectory ? file : null;
}

/** Reads the referenced PDF from storage, checking the stored record's type and size first. */
export async function loadReferencedPdf(
    fileReference: any,
    tenantId: string,
    deps: LoadReferencedPdfDeps,
): Promise<LoadReferencedPdfResult> {
    const file = await findReferencedFile(fileReference, tenantId, deps);
    if (!file) return { ok: false, reason: "not-found" };
    if (file.mimeType !== "application/pdf") return { ok: false, reason: "not-pdf" };
    if (typeof file.size === "number" && file.size > deps.maxBytes) {
        return { ok: false, reason: "too-large" };
    }
    const buffer = await deps.readStoredFile(file.path, deps.maxBytes);
    return { ok: true, buffer };
}
